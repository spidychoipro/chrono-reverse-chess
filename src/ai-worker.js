import * as Engine from './engine.js';
self.onmessage = ({ data }) => {
  Engine.setFen(data.fen, { resetRepetition: true });
  self.postMessage(Engine.findBestMove(data));
};
