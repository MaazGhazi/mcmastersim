import './ui/ui.css';
import { Game } from './game/game.js';
import { watchForUpdates } from './ui/update.js';

const canvas = document.getElementById('scene');
const ui = document.getElementById('ui');
canvas.tabIndex = 0;

function supported() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

if (!supported()) {
  ui.innerHTML = '<div class="plate" style="bottom:40%"><div class="plate-head"><div class="code">MAC</div><div><h1>McMaster Simulator</h1><p>This browser can’t run WebGL 2, which the game needs. Try a current version of Chrome, Edge, Firefox or Safari.</p></div></div></div>';
} else {
  const game = new Game({ canvas, ui });
  game.boot();
  watchForUpdates(ui);
}
