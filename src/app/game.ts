import { CONFIG } from '../config.ts';
import { Renderer } from '../render/renderer.ts';
import type { Creature } from '../sim/creature.ts';
import { seedFromText } from '../sim/rng.ts';
import { loadWorld, saveWorld } from '../sim/serialize.ts';
import { World } from '../sim/world.ts';
import { CreaturePanel } from '../ui/creaturePanel.ts';
import { button, plural, setText } from '../ui/dom.ts';
import { GodPanel } from '../ui/godPanel.ts';
import type { Settlers } from '../sim/tribes.ts';
import { TribesPanel } from '../ui/tribesPanel.ts';
import { SavesPanel } from '../ui/savesPanel.ts';
import { WorldPanel } from '../ui/worldPanel.ts';
import { attachInput } from './input.ts';
import { getWorld, listWorlds, putWorld, removeWorld } from './storage.ts';

const SEASONS = ['весна', 'лето', 'осень', 'зима'];
/** Time per frame the simulation may take before it yields to drawing. */
const STEP_BUDGET_MS = 12;
/** A frame of 60 a second, less what the browser needs for itself: steps get what drawing leaves of it. */
const FRAME_MS = 15.5;
const LEAST_BUDGET_MS = 5;
/** So many seconds of the world may be caught up after a hitch. */
const CATCH_UP = 0.15;
const AUTOSAVE_MS = 60_000;

type Tab = 'world' | 'creature' | 'tribes' | 'god' | 'saves';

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
  private tab: Tab = 'world';
  private following = false;
  private noticeTimer = 0;
  private readonly side = $('side');
  private readonly tabs = new Map<Tab, { button: HTMLButtonElement; root: HTMLElement }>();
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly worldPanel = new WorldPanel((id) => this.showOne((c) => c.species === id));
  private readonly creaturePanel = new CreaturePanel((id) => this.select(id, true), () => this.setFollowing(!this.following));
  private readonly tribes = new TribesPanel({
    look: (id) => this.lookAs(id),
    goTo: (x, y) => this.renderer.camera.flyTo(x, y, Math.max(14, this.renderer.camera.scale)),
    person: (id) => this.select(id, true),
    place: (id) => (this.renderer.selectedPlace = id),
  });
  private readonly god: GodPanel;
  private readonly saves: SavesPanel;

  constructor(world: World) {
    this.world = world;
    const canvas = $<HTMLCanvasElement>('map');
    this.god = new GodPanel(
      (c) => {
        this.world.command(c);
        this.world.applyCommands();
      },
      () => {
        canvas.classList.toggle('tool', !!this.god?.tool);
        if (this.renderer) this.renderer.brush = null;
      },
    );
    this.saves = new SavesPanel({
      save: () => this.store(`world-${Date.now()}`, true),
      load: (key) => this.load(key),
      remove: removeWorld,
      create: (text: string, settlers: Settlers, size: number) => this.replace(new World(text ? seedFromText(text) : randomSeed(), settlers, size), 'Новый мир создан'),
      list: listWorlds,
    });
    this.buildTabs();
    this.buildSpeeds();
    this.renderer = new Renderer(canvas, world);
    this.afterWorldChange();

    $('eyes-off').addEventListener('click', () => this.lookAs(0));
    attachInput(canvas, this.renderer.camera, { tap: (x, y) => this.tap(x, y) });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') this.moveBrush(e.offsetX, e.offsetY);
    });
    canvas.addEventListener('pointerleave', () => (this.renderer.brush = null));
    // Dragging the map by hand means the player no longer wants to follow.
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons && this.following && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.setFollowing(false);
    });
    new ResizeObserver(() => this.renderer.resize()).observe($('stage'));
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
    if (now - this.lastPanel > (this.tab === 'creature' ? 100 : 500)) {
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
    setText($('date'), `Год ${Math.floor(w.year)}, ${season}. ${people} ${plural(people, 'человек', 'человека', 'человек')}, ${animals} ${plural(animals, 'животное', 'животных', 'животных')}${this.lagging ? '. Компьютер не успевает за этой скоростью' : ''}`);
    if (this.side.classList.contains('closed')) return;
    if (this.tab === 'world') this.worldPanel.update(w);
    if (this.tab === 'creature') this.creaturePanel.update(w);
    if (this.tab === 'tribes') this.tribes.update(w, this.renderer.viewedTribe);
    if (this.tab === 'god') this.god.update(w);
  }

  private buildTabs(): void {
    const items: [Tab, string, HTMLElement][] = [
      ['world', 'Мир', this.worldPanel.root],
      ['creature', 'Существо', this.creaturePanel.root],
      ['tribes', 'Племена', this.tribes.root],
      ['god', 'Бог', this.god.root],
      ['saves', 'Миры', this.saves.root],
    ];
    for (const [tab, name, root] of items) {
      const b = button(name, () => this.openTab(tab, true));
      b.setAttribute('role', 'tab');
      this.tabs.set(tab, { button: b, root });
      $('tabs').append(b);
      $('panel').append(root);
    }
    if (matchMedia('(max-width: 760px)').matches) this.side.classList.add('closed');
    this.openTab('world', false);
  }

  /** On a phone tapping the open tab folds the panel away. */
  private openTab(tab: Tab, byHand: boolean): void {
    const phone = matchMedia('(max-width: 760px)').matches;
    if (byHand) this.side.classList.toggle('closed', phone && tab === this.tab && !this.side.classList.contains('closed'));
    if (tab !== this.tab) $('panel').scrollTop = 0;
    this.tab = tab;
    const open = !this.side.classList.contains('closed');
    for (const [key, t] of this.tabs) {
      t.button.setAttribute('aria-selected', String(open && key === tab));
      t.root.hidden = key !== tab;
    }
    if (tab === 'saves') void this.saves.refresh().catch(() => this.notify('Хранилище браузера недоступно'));
    this.lastPanel = 0;
  }

  private buildSpeeds(): void {
    const speeds = [0, ...CONFIG.time.speeds];
    for (const s of speeds) {
      const b = button(s === 0 ? 'Пауза' : `x${s}`, () => this.setSpeed(s));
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
    else if (e.key === 'Escape') this.select(0, false);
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
    const who = this.renderer.pick(x, y);
    const place = who ? 0 : this.renderer.pickPlace(x, y);
    this.select(who?.id ?? 0, false);
    if (!place) return;
    this.tribes.choosePlace(place);
    this.side.classList.remove('closed');
    this.openTab('tribes', false);
  }

  private moveBrush(x: number, y: number): void {
    this.renderer.brush = this.god.tool ? { x, y, radius: this.god.radius } : null;
  }

  private select(id: number, fly: boolean): void {
    const c = this.world.byId.get(id) ?? null;
    this.renderer.selectedId = c ? id : 0;
    this.creaturePanel.show(c);
    if (!c) {
      this.setFollowing(false);
      return;
    }
    if (fly) this.renderer.camera.flyTo(c.x, c.y, Math.max(26, this.renderer.camera.scale));
    this.side.classList.remove('closed');
    this.openTab('creature', false);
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

