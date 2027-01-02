import { CONFIG } from '../config.ts';
import { Renderer } from '../render/renderer.ts';
import type { Creature } from '../sim/creature.ts';
import type { Sign } from '../sim/events.ts';
import type { Entry } from '../sim/mind.ts';
import { seedFromText } from '../sim/rng.ts';
import { loadWorld, saveWorld } from '../sim/serialize.ts';
import { World } from '../sim/world.ts';
import { ChroniclePanel } from '../ui/chronicle.ts';
import { CreaturePanel } from '../ui/creaturePanel.ts';
import { button, el, plural, setText } from '../ui/dom.ts';
import { GodPanel } from '../ui/godPanel.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { LayersPanel } from '../ui/layersPanel.ts';
import type { Settlers } from '../sim/tribes.ts';
import { TribesPanel } from '../ui/tribesPanel.ts';
import { SavesPanel } from '../ui/savesPanel.ts';
import { GREAT } from '../ui/words.ts';
import { WorldPanel } from '../ui/worldPanel.ts';
import { attachInput } from './input.ts';
import { getWorld, keepLayers, listWorlds, putWorld, readLayers, removeWorld } from './storage.ts';

const SEASONS = ['весна', 'лето', 'осень', 'зима'];
/** Time per frame the simulation may take before it yields to drawing. */
const STEP_BUDGET_MS = 12;
/** A frame of 60 a second, less what the browser needs for itself: steps get what drawing leaves of it. */
const FRAME_MS = 15.5;
const LEAST_BUDGET_MS = 5;
/** So many seconds of the world may be caught up after a hitch. */
const CATCH_UP = 0.15;
const AUTOSAVE_MS = 60_000;

/** Closer than this, in pixels per tile, an animal by a house can be told from the house. */
const NEAR = 14;

/**
 * Events the camera flies to by itself. None for now: the player wants the flights kept for something greater than
 * what has happened here so far. The first candidate would be 'iron'.
 */
const FLIGHTS: ReadonlySet<Sign> = new Set<Sign>();

const SECTIONS = [
  ['tribes', 'Племена'], ['chronicle', 'Летопись'], ['island', 'Остров'], ['layers', 'Слои'], ['god', 'Бог'], ['saves', 'Миры'],
] as const satisfies readonly (readonly [IconName, string])[];

type Section = (typeof SECTIONS)[number][0];
/** What the drawer shows: a section of the rail or the card of a creature, which only the map opens. */
type View = Section | 'creature';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class Game {
  world: World;
  readonly renderer: Renderer;
  speed = 1;
  private debt = 0;
  /** What drawing a frame takes lately, in ms. */
  private drawing = 4;
  private lagging = false;
  private last = performance.now();
  private lastPanel = 0;
  private lastSave = performance.now();
  private view: View | null = null;
  /** The drawer was opened from the map, so a tap on empty land closes it. */
  private byTap = false;
  /** Everything but the map is hidden. */
  private bare = false;
  private following = false;
  private noticeTimer = 0;
  /** The last line of the chronicle when the camera last looked for something to fly to. */
  private lastEvent: Entry | null = null;
  private readonly rail = new Map<View, HTMLButtonElement>();
  private readonly hide = railButton('hide', HIDE, () => this.setBare(!this.bare));
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly worldPanel = new WorldPanel((id) => this.showOne((c) => c.species === id));
  private readonly creaturePanel = new CreaturePanel((id) => this.select(id, true), () => this.setFollowing(!this.following));
  private readonly chronicle = new ChroniclePanel({ person: (id) => this.select(id, true), event: (e) => this.choose(e) });
  private readonly layers: LayersPanel;
  private readonly tribes = new TribesPanel({
    look: (id) => this.lookAs(id),
    goTo: (x, y) => this.renderer.camera.flyTo(x, y, Math.max(14, this.renderer.camera.scale)),
    person: (id) => this.select(id, true),
    event: (e) => this.choose(e),
    place: (id) => (this.renderer.selectedPlace = id),
  });
  private readonly god: GodPanel;
  private readonly saves: SavesPanel;

  constructor(world: World) {
    this.world = world;
    const canvas = $<HTMLCanvasElement>('map');
    this.renderer = new Renderer(canvas, world);
    this.renderer.layers = readLayers();
    this.layers = new LayersPanel(this.renderer.layers, (layers) => {
      this.renderer.layers = layers;
      keepLayers(layers);
    });
    this.god = new GodPanel(
      (c) => {
        this.world.command(c);
        this.world.applyCommands();
      },
      () => {
        // The first call comes from the panel itself while it is being built.
        const name = this.god?.toolName ?? '';
        canvas.classList.toggle('tool', !!name);
        this.renderer.brush = null;
        $('tool').hidden = !name;
        setText($('tool-name'), `${name}: нажмите на карту`);
      },
    );
    this.saves = new SavesPanel({
      save: () => this.store(`world-${Date.now()}`, true),
      load: (key) => this.load(key),
      remove: removeWorld,
      create: (text: string, settlers: Settlers, size: number) => this.replace(new World(text ? seedFromText(text) : randomSeed(), settlers, size), 'Новый мир создан'),
      list: listWorlds,
    });
    this.buildRail();
    this.buildSpeeds();
    this.afterWorldChange();
    // A phone has no room to spare.
    this.open(isPhone() ? null : 'tribes');
    this.renderer.camera.fit();

    $('eyes-off').addEventListener('click', () => this.lookAs(0));
    $('tool-off').addEventListener('click', () => this.god.drop());
    attachInput(canvas, this.renderer.camera, { tap: (x, y) => this.tap(x, y) });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') this.moveBrush(e.offsetX, e.offsetY);
    });
    canvas.addEventListener('pointerleave', () => (this.renderer.brush = null));
    // Dragging the map by hand means the player no longer wants to follow.
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons && this.following && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.setFollowing(false);
    });
    new ResizeObserver(() => {
      this.renderer.resize();
      this.measure();
    }).observe($('stage'));
    addEventListener('keydown', (e) => this.key(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.store('auto', false);
    });
    requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number): void {
    // After a hidden tab or a hiccup continue from where we were, do not fast-forward.
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.debt += dt * CONFIG.time.ticksPerSecond * this.speed;
    const started = performance.now();
    const budget = Math.max(LEAST_BUDGET_MS, Math.min(STEP_BUDGET_MS, FRAME_MS - this.drawing));
    for (let steps = 1; this.debt >= 1; steps++) {
      this.world.step();
      this.debt--;
      // Stop when the next step, taking as long as these did, would not fit any more.
      if ((performance.now() - started) * (1 + 1 / steps) > budget) break;
    }
    // After a hitch the world catches up, but it does not run after more than it can ever do.
    const most = Math.max(3, CATCH_UP * CONFIG.time.ticksPerSecond * this.speed);
    this.lagging = this.debt > most;
    if (this.lagging) this.debt = most;

    if (this.following) {
      const c = this.world.byId.get(this.renderer.selectedId);
      if (c && this.renderer.isSeen(c)) this.renderer.camera.flyTo(c.x, c.y);
      else {
        this.setFollowing(false);
        if (c) this.notify(this.renderer.viewedTribe ? 'Племя больше не видит, кто это' : 'Животное ушло туда, где люди ещё не были');
      }
    }
    const viewed = this.world.tribes.get(this.renderer.viewedTribe);
    if (viewed?.ended) {
      this.notify(`Племени ${viewed.name} больше нет`);
      this.lookAs(0);
    }
    const drawn = performance.now();
    this.renderer.draw(dt, this.speed);
    this.drawing += (performance.now() - drawn - this.drawing) * 0.1;
    if (now - this.lastPanel > (this.view === 'creature' ? 100 : 500)) {
      this.lastPanel = now;
      this.updatePanels();
    }
    if (now - this.lastSave > AUTOSAVE_MS && this.speed > 0) {
      this.lastSave = now;
      void this.store('auto', false);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  private updatePanels(): void {
    const w = this.world;
    const season = SEASONS[Math.floor((w.year % 1) * 4)];
    let people = 0;
    for (const c of w.creatures) if (c.tribe) people++;
    const animals = w.creatures.length - people;
    setText($('date'), `Год ${Math.floor(w.year)}, ${season}`);
    setText($('people'), `${people} ${plural(people, 'человек', 'человека', 'человек')}`);
    setText($('animals'), `, ${animals} ${plural(animals, 'животное', 'животных', 'животных')}`);
    $('lag').hidden = !this.lagging;
    if (this.view === 'tribes') this.tribes.update(w, this.renderer.viewedTribe);
    if (this.view === 'chronicle') this.chronicle.update(w);
    if (this.view === 'island') this.worldPanel.update(w);
    if (this.view === 'creature') this.creaturePanel.update(w);
    if (this.view === 'god') this.god.update(w);
    this.flyToNews();
  }

  /** Takes the player to something great that has just happened, unless they are busy. */
  private flyToNews(): void {
    const { chronicle } = this.world;
    const from = chronicle.lastIndexOf(this.lastEvent!) + 1;
    const news = from || !this.lastEvent ? chronicle.slice(from).filter((e) => e.sign && FLIGHTS.has(e.sign) && e.x !== undefined) : [];
    this.lastEvent = chronicle.at(-1) ?? null;
    const e = news.at(-1);
    if (!e || this.following || this.god.tool || this.renderer.viewedTribe) return;
    this.choose(e);
    this.renderer.camera.flyTo(e.x!, e.y!, Math.max(NEAR, this.renderer.camera.scale));
    this.notify(`${GREAT[e.sign!]}!`);
  }

  /** Points out on the map where something happened. The camera stays where it is. */
  private choose(e: Entry | null): void {
    this.renderer.marks.chosen = e;
    this.chronicle.choose(e);
  }

  private get views(): Record<View, HTMLElement> {
    return {
      tribes: this.tribes.root, chronicle: this.chronicle.root, island: this.worldPanel.root, layers: this.layers.root,
      god: this.god.root, saves: this.saves.root, creature: this.creaturePanel.root,
    };
  }

  private buildRail(): void {
    for (const [section, name] of SECTIONS) {
      const b = railButton(section, name, () => (this.view === section ? this.close() : this.open(section)));
      b.setAttribute('aria-controls', 'drawer');
      this.rail.set(section, b);
      $('rail').append(b);
    }
    $('rail').append(this.hide);
    const close = el('button', { type: 'button', id: 'drawer-off', 'aria-label': 'Закрыть', title: 'Закрыть', onclick: () => this.close() }, icon('close'));
    $('drawer-head').append(close);
    $('panel').append(...Object.values(this.views));
  }

  /** Shows one view in the drawer, or with null puts the drawer away. */
  private open(view: View | null, byTap = false): void {
    if (view !== this.view) $('panel').scrollTop = 0;
    this.view = view;
    this.byTap = byTap;
    $('drawer').hidden = !view;
    for (const [key, root] of Object.entries(this.views)) root.hidden = key !== view;
    for (const [key, b] of this.rail) b.setAttribute('aria-expanded', String(key === view));
    setText($('drawer-name'), SECTIONS.find(([key]) => key === view)?.[1] ?? 'Карточка');
    if (view === 'saves') void this.saves.refresh().catch(() => this.notify('Хранилище браузера недоступно'));
    this.measure();
    this.lastPanel = 0;
  }

  /** Puts the drawer away together with what it was about. Who is being followed stays chosen. */
  private close(): void {
    const { view } = this;
    if ($('drawer').contains(document.activeElement)) this.rail.get(view!)?.focus();
    this.open(null);
    this.choose(null);
    if (view === 'tribes') this.tribes.choosePlace(0);
    if (view === 'creature' && !this.following) this.select(0, false);
  }

  /** Tells the camera how much of the map the drawer covers: a sheet from below on a phone, a card at the side elsewhere. */
  private measure(): void {
    const stage = $('stage').getBoundingClientRect();
    const box = $('drawer').getBoundingClientRect();
    if (!this.view) this.renderer.camera.setCovered(0, 0);
    else if (isPhone()) this.renderer.camera.setCovered(0, stage.bottom - box.top);
    else this.renderer.camera.setCovered(stage.right - box.left, 0);
  }

  /** Leaves nothing on the screen but the map and one button. */
  private setBare(on: boolean): void {
    if (on) {
      this.god.drop();
      if (this.view) this.close();
      this.notify(matchMedia('(hover: hover)').matches ? 'Панели скрыты. Вернуть их: кнопка с глазом или клавиша H' : 'Панели скрыты. Вернуть их: кнопка с глазом');
    }
    this.bare = on;
    document.body.classList.toggle('bare', on);
    this.hide.replaceChildren(...railFace(on ? 'show' : 'hide', on ? 'Показать панели' : HIDE));
  }

  private buildSpeeds(): void {
    const speeds = [0, ...CONFIG.time.speeds];
    for (const s of speeds) {
      const b = button(s === 0 ? '' : `x${s}`, () => this.setSpeed(s));
      if (s === 0) {
        b.append(icon('pause'));
        b.ariaLabel = b.title = 'Пауза';
      }
      this.speedButtons.set(s, b);
      $('speeds').append(b);
    }
    this.setSpeed(1);
  }

  private setSpeed(speed: number): void {
    this.speed = speed;
    this.debt = 0;
    for (const [s, b] of this.speedButtons) b.setAttribute('aria-pressed', String(s === speed));
  }

  private key(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space') {
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      this.setSpeed(this.speed === 0 ? 1 : 0);
    } else if (['1', '2', '3'].includes(e.key)) this.setSpeed(CONFIG.time.speeds[Number(e.key) - 1]!);
    else if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) this.setBare(!this.bare);
    else if (e.key === 'Escape') {
      if (this.god.tool) this.god.drop();
      else if (this.view) this.close();
      else if (this.bare) this.setBare(false);
      else this.select(0, false);
    }
  }

  private tap(x: number, y: number): void {
    const { camera } = this.renderer;
    if (this.god.tool) {
      const wx = camera.toWorldX(x);
      const wy = camera.toWorldY(y);
      if (!this.world.terrain.isLand(wx, wy) && this.god.tool !== 'remove' && this.god.tool !== 'food') this.notify('Здесь вода, выберите место на суше');
      else if (['grazer', 'hunter', 'random'].includes(this.god.tool) && !this.renderer.isSeen({ x: wx, y: wy })) this.notify('Животные поселены, но люди здесь ещё не были и не видят их');
      this.god.useAt(wx, wy);
      this.moveBrush(x, y);
      return;
    }
    const event = this.renderer.marks.at(x, y);
    if (event) {
      this.select(0, false);
      this.open('chronicle', true);
      this.chronicle.update(this.world);
      return this.choose(event);
    }
    // People first. From afar a tap among houses means the houses, not the specks between them.
    const who = this.renderer.pick(x, y);
    const place = who && (who.tribe || camera.scale >= NEAR) ? 0 : this.renderer.pickPlace(x, y);
    if (who && !place) return this.select(who.id, false, true);
    const wasOpen = this.byTap;
    this.select(0, false);
    this.choose(null);
    if (place) {
      this.open('tribes', true);
      this.tribes.choosePlace(place);
    } else if (wasOpen && this.view) this.close();
  }

  private moveBrush(x: number, y: number): void {
    this.renderer.brush = this.god.tool ? { x, y, radius: this.god.radius } : null;
  }

  private select(id: number, fly: boolean, byTap = false): void {
    const c = this.world.byId.get(id) ?? null;
    this.renderer.selectedId = c ? id : 0;
    this.creaturePanel.show(c);
    if (!c) {
      this.setFollowing(false);
      if (this.view === 'creature') this.open(null);
      return;
    }
    this.choose(null);
    this.open('creature', byTap);
    if (fly) this.renderer.camera.flyTo(c.x, c.y, Math.max(26, this.renderer.camera.scale));
  }

  private showOne(wanted: (c: Creature) => boolean): void {
    const c = this.world.creatures.find((o) => wanted(o) && this.renderer.isSeen(o));
    if (c) this.select(c.id, true);
    else this.notify('На разведанной земле никого из них нет');
  }

  /** Shows the island through the eyes of a tribe, 0 for the whole map of the chronicler. */
  private lookAs(tribe: number): void {
    this.renderer.lookAs(tribe);
    const c = this.world.byId.get(this.renderer.selectedId);
    if (c && !this.renderer.isSeen(c)) this.select(0, false);
    this.showViewer();
    this.lastPanel = 0;
  }

  private showViewer(): void {
    const tribe = this.world.tribes.get(this.renderer.viewedTribe);
    $('eyes').hidden = !tribe;
    if (tribe) setText($('eyes-name'), `Глазами племени ${tribe.name}`);
  }

  private setFollowing(on: boolean): void {
    this.following = on;
    this.creaturePanel.follow.setAttribute('aria-pressed', String(on));
    if (on && this.renderer.camera.scale < 26) {
      const c = this.world.byId.get(this.renderer.selectedId);
      if (c) this.renderer.camera.scale = 26;
    }
  }

  private async store(key: string, tell: boolean): Promise<void> {
    try {
      const w = this.world;
      await putWorld({ key, seed: w.seed, year: Math.floor(w.year), count: w.creatures.length, savedAt: Date.now() }, saveWorld(w));
      if (tell) this.notify('Мир сохранён');
    } catch (error) {
      console.warn('Saving failed', error);
      if (tell) this.notify('Не удалось сохранить: хранилище браузера недоступно');
    }
  }

  private async load(key: string): Promise<void> {
    try {
      const save = await getWorld(key);
      if (!save) throw new Error(`No world under ${key}`);
      this.replace(loadWorld(save), 'Мир загружен');
    } catch (error) {
      console.warn('Loading failed', error);
      this.notify('Не удалось загрузить этот мир');
    }
  }

  private replace(world: World, message: string): void {
    this.world = world;
    this.renderer.setWorld(world);
    this.afterWorldChange();
    this.notify(message);
  }

  private afterWorldChange(): void {
    this.select(0, false);
    this.tribes.setWorld(this.world);
    this.chronicle.setWorld();
    this.lastEvent = this.world.chronicle.at(-1) ?? null;
    this.debt = 0;
    this.lastSave = performance.now();
    this.saves.setSeed(this.world.seed);
    this.god.sync(this.world);
    this.showViewer();
    this.lastPanel = 0;
  }

  private notify(text: string): void {
    const n = $('notice');
    n.textContent = text;
    n.classList.add('show');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => n.classList.remove('show'), 2600);
  }
}

function isPhone(): boolean {
  return matchMedia('(max-width: 760px)').matches;
}

/** On a phone the names stand in a row and have to be short. */
const HIDE = isPhone() ? 'Скрыть' : 'Скрыть всё';

/** An icon with its name, which shows beside it, or under it on a phone. */
function railFace(name: IconName, text: string): Node[] {
  return [icon(name), el('span', {}, text)];
}

function railButton(name: IconName, text: string, onclick: () => void): HTMLButtonElement {
  return el('button', { type: 'button', onclick }, ...railFace(name, text));
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

/** The address may name a seed; otherwise the last world continues. */
export async function firstWorld(): Promise<World> {
  const asked = new URLSearchParams(location.search).get('seed');
  if (asked) return new World(seedFromText(asked));
  try {
    const save = await getWorld('auto');
    if (save) return loadWorld(save);
  } catch (error) {
    console.warn('No usable autosave, starting a new world', error);
  }
  return new World(randomSeed());
}

