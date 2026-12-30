import './ui/style.css';
import { Game, firstWorld } from './app/game.ts';

const game = new Game(await firstWorld());
if (import.meta.env.DEV) Object.assign(window, { game });
