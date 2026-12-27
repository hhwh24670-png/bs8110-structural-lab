import './styles.css';
import { BeamScene } from './scene/BeamScene.js';
import { AppUI } from './ui/AppUI.js';

const root = document.getElementById('app');
const ui = new AppUI(root, null);
const canvas = ui.getCanvas();
const scene = new BeamScene(canvas, {
  onSelect: (info) => ui.showPick(info)
});
ui.setScene(scene);

// Signal ready state for headless capture verification
window.__BEAM_LAB_READY__ = true;

// Clean resource disposal on page unload
window.addEventListener('beforeunload', () => {
  scene.dispose();
});
