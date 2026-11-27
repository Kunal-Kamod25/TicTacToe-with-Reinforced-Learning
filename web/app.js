const WINNING_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

const MODEL_SHAPES = [
  ["w0", 256 * 9], ["b0", 256],
  ["w2", 256 * 256], ["b2", 256],
  ["w4", 9 * 256], ["b4", 9],
];

const elements = {
  setup: document.querySelector("#setup-screen"),
  form: document.querySelector("#setup-form"),
  game: document.querySelector("#game-screen"),
  start: document.querySelector("#start-button"),
  modelStatus: document.querySelector("#model-status"),
  playerOne: document.querySelector("#player-one"),
  playerTwo: document.querySelector("#player-two"),
  playerTwoLabel: document.querySelector("#player-two-label"),
  pieceLegend: document.querySelector("#piece-legend"),
  cells: [...document.querySelectorAll(".cell")],
  turn: document.querySelector("#turn-indicator"),
  xName: document.querySelector("#x-name"),
  oName: document.querySelector("#o-name"),
  xScore: document.querySelector("#x-score"),
  oScore: document.querySelector("#o-score"),
  drawScore: document.querySelector("#draw-score"),
  next: document.querySelector("#next-game-button"),
};

let model;
let game;
let scores = { 1: 0, 2: 0, draws: 0 };

function setModelStatus(message, state) {
  elements.modelStatus.classList.remove("ready", "error");
  if (state) elements.modelStatus.classList.add(state);
  elements.modelStatus.replaceChildren();
  const dot = document.createElement("span");
  dot.className = "status-dot";
  dot.setAttribute("aria-hidden", "true");
  elements.modelStatus.append(dot, document.createTextNode(message));
}

async function loadModel() {
  const response = await fetch(new URL("./model.bin", document.baseURI));
  if (!response.ok) throw new Error(`Could not download DQN weights (HTTP ${response.status}).`);

  const buffer = await response.arrayBuffer();
  const view = new DataView(buffer);
  const weights = {};
  let offset = 0;
  for (const [name, count] of MODEL_SHAPES) {
    if (offset + count * 4 > view.byteLength) throw new Error("DQN weights file is incomplete.");
    const values = new Float32Array(count);
    for (let i = 0; i < count; i += 1) values[i] = view.getFloat32(offset + i * 4, true);
    weights[name] = values;
    offset += count * 4;
  }
  if (offset !== view.byteLength) throw new Error("DQN weights file has an unexpected format.");
  return weights;
}

function linear(input, weights, bias, inputSize, outputSize) {
  const output = new Float32Array(outputSize);
  for (let row = 0; row < outputSize; row += 1) {
    let value = bias[row];
    const rowStart = row * inputSize;
    for (let column = 0; column < inputSize; column += 1) {
      value += weights[rowStart + column] * input[column];
    }
    output[row] = value;
  }
  return output;
}

function getDqnMove(board, aiPiece) {
  const input = Float32Array.from(board, (piece) => piece === aiPiece ? 1 : piece === 0 ? 0 : -1);
  const hiddenOne = linear(input, model.w0, model.b0, 9, 256);
  for (let i = 0; i < hiddenOne.length; i += 1) hiddenOne[i] = Math.max(0, hiddenOne[i]);
  const hiddenTwo = linear(hiddenOne, model.w2, model.b2, 256, 256);
  for (let i = 0; i < hiddenTwo.length; i += 1) hiddenTwo[i] = Math.max(0, hiddenTwo[i]);
  const qValues = linear(hiddenTwo, model.w4, model.b4, 256, 9);

  let bestMove = -1;
  for (let i = 0; i < board.length; i += 1) {
    if (board[i] === 0 && (bestMove === -1 || qValues[i] > qValues[bestMove])) bestMove = i;
  }
  if (bestMove === -1) throw new Error("The DQN was asked to move on a full board.");
  return bestMove;
}

function getOutcome(board) {
  for (const line of WINNING_LINES) {
    const [first, second, third] = line;
    if (board[first] !== 0 && board[first] === board[second] && board[first] === board[third]) {
      return { winner: board[first], line };
    }
  }
  return board.every((cell) => cell !== 0) ? { winner: 0, line: [] } : null;
}

function currentPlayerName(piece) {
  return piece === 1 ? game.names[1] : game.names[2];
}

function render() {
  elements.cells.forEach((cell, index) => {
    const piece = game.board[index];
    cell.textContent = piece === 1 ? "X" : piece === 2 ? "O" : "";
    cell.classList.toggle("o-mark", piece === 2);
    cell.classList.toggle("winning-cell", game.winningLine.includes(index));
    cell.disabled = game.over || piece !== 0 || (game.mode === "ai" && game.current === game.aiPiece);
  });

  if (game.outcome !== null) {
    elements.turn.textContent = game.outcome === 0 ? "A well-played draw." : `${currentPlayerName(game.outcome)} wins this round!`;
  } else if (game.mode === "ai" && game.current === game.aiPiece) {
    elements.turn.textContent = "The DQN is thinking…";
  } else {
    elements.turn.textContent = `${currentPlayerName(game.current)} to move · ${game.current === 1 ? "X" : "O"}`;
  }

  elements.xName.textContent = game.names[1];
  elements.oName.textContent = game.names[2];
  elements.xScore.textContent = scores[1];
  elements.oScore.textContent = scores[2];
  elements.drawScore.textContent = scores.draws;
  elements.next.hidden = !game.over;
}

function finishRound(outcome) {
  game.over = true;
  game.outcome = outcome.winner;
  game.winningLine = outcome.line;
  if (outcome.winner === 0) scores.draws += 1;
  else scores[outcome.winner] += 1;
}

function playMove(index) {
  if (game.over || game.board[index] !== 0) return;
  game.board[index] = game.current;
  const outcome = getOutcome(game.board);
  if (outcome) {
    finishRound(outcome);
  } else {
    game.current = game.current === 1 ? 2 : 1;
  }
}

function playAiTurn() {
  if (game.mode !== "ai" || game.over || game.current !== game.aiPiece) return;
  const move = getDqnMove(game.board, game.aiPiece);
  playMove(move);
}

function startRound(firstPlayer = 1) {
  game.board = Array(9).fill(0);
  game.current = firstPlayer;
  game.over = false;
  game.outcome = null;
  game.winningLine = [];
  render();
  playAiTurn();
  render();
}

function startGame(formData) {
  const mode = formData.get("mode");
  const playerOneName = formData.get("playerOne").trim() || "Player 1";
  const playerTwoName = formData.get("playerTwo").trim() || "Player 2";
  const playerOnePiece = Number(formData.get("piece"));
  const playerTwoPiece = playerOnePiece === 1 ? 2 : 1;

  game = {
    mode,
    aiPiece: playerTwoPiece,
    names: mode === "ai"
      ? { [playerOnePiece]: playerOneName, [playerTwoPiece]: "DQN" }
      : { [playerOnePiece]: playerOneName, [playerTwoPiece]: playerTwoName },
    board: [],
    current: 1,
    over: false,
    outcome: null,
    winningLine: [],
  };
  scores = { 1: 0, 2: 0, draws: 0 };
  elements.setup.hidden = true;
  elements.game.hidden = false;
  startRound();
}

document.querySelectorAll('input[name="mode"]').forEach((input) => {
  input.addEventListener("change", () => {
    const isLocal = input.value === "local" && input.checked;
    elements.playerTwo.hidden = !isLocal;
    elements.playerTwoLabel.hidden = !isLocal;
    elements.pieceLegend.textContent = isLocal ? "Player 1’s piece" : "Choose your piece";
  });
});

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!model) return;
  startGame(new FormData(elements.form));
});

elements.cells.forEach((cell) => {
  cell.addEventListener("click", () => {
    if (!game || cell.disabled) return;
    playMove(Number(cell.dataset.cell));
    playAiTurn();
    render();
  });
});

document.querySelector("#reset-button").addEventListener("click", () => startRound());
elements.next.addEventListener("click", () => {
  const firstPlayer = game.outcome || 1;
  startRound(firstPlayer);
});
document.querySelector("#menu-button").addEventListener("click", () => {
  elements.game.hidden = true;
  elements.setup.hidden = false;
});

loadModel().then((weights) => {
  model = weights;
  elements.start.disabled = false;
  setModelStatus("DQN ready · running in browser", "ready");
}).catch((error) => {
  elements.start.disabled = true;
  setModelStatus("DQN unavailable · " + error.message, "error");
});
