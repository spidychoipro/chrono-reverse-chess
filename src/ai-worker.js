import * as Engine from './engine.js?v=mobile-2';
self.onmessage = ({ data }) => {
  Engine.setFen(data.fen, { resetRepetition: true });
  self.postMessage(Engine.findBestMove(data));
};
