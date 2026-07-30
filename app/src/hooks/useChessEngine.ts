import { useState, useCallback, useRef, useEffect } from 'react';
import { Chess, type Square, type Move as ChessMove } from 'chess.js';
import type { Difficulty, Move } from '@/types';

// ─── Piece-square tables for positional bonuses ───────────────────────────────
// Values are from White's perspective; flipped for Black.

const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Pawn table (rank 0 = rank 1 for white)
const PAWN_TABLE = [
  [0,  0,  0,  0,  0,  0,  0,  0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5,  5,  10, 25, 25, 10,  5,  5],
  [0,  0,  0,  20, 20,  0,  0,  0],
  [5, -5, -10,  0,  0,-10, -5,  5],
  [5, 10,  10,-20,-20, 10, 10,  5],
  [0,  0,  0,  0,  0,  0,  0,  0],
];

const KNIGHT_TABLE = [
  [-50,-40,-30,-30,-30,-30,-40,-50],
  [-40,-20,  0,  0,  0,  0,-20,-40],
  [-30,  0, 10, 15, 15, 10,  0,-30],
  [-30,  5, 15, 20, 20, 15,  5,-30],
  [-30,  0, 15, 20, 20, 15,  0,-30],
  [-30,  5, 10, 15, 15, 10,  5,-30],
  [-40,-20,  0,  5,  5,  0,-20,-40],
  [-50,-40,-30,-30,-30,-30,-40,-50],
];

const BISHOP_TABLE = [
  [-20,-10,-10,-10,-10,-10,-10,-20],
  [-10,  0,  0,  0,  0,  0,  0,-10],
  [-10,  0,  5, 10, 10,  5,  0,-10],
  [-10,  5,  5, 10, 10,  5,  5,-10],
  [-10,  0, 10, 10, 10, 10,  0,-10],
  [-10, 10, 10, 10, 10, 10, 10,-10],
  [-10,  5,  0,  0,  0,  0,  5,-10],
  [-20,-10,-10,-10,-10,-10,-10,-20],
];

const ROOK_TABLE = [
  [0,  0,  0,  0,  0,  0,  0,  0],
  [5, 10, 10, 10, 10, 10, 10,  5],
  [-5,  0,  0,  0,  0,  0,  0, -5],
  [-5,  0,  0,  0,  0,  0,  0, -5],
  [-5,  0,  0,  0,  0,  0,  0, -5],
  [-5,  0,  0,  0,  0,  0,  0, -5],
  [-5,  0,  0,  0,  0,  0,  0, -5],
  [0,  0,  0,  5,  5,  0,  0,  0],
];

const QUEEN_TABLE = [
  [-20,-10,-10, -5, -5,-10,-10,-20],
  [-10,  0,  0,  0,  0,  0,  0,-10],
  [-10,  0,  5,  5,  5,  5,  0,-10],
  [-5,   0,  5,  5,  5,  5,  0, -5],
  [0,    0,  5,  5,  5,  5,  0, -5],
  [-10,  5,  5,  5,  5,  5,  0,-10],
  [-10,  0,  5,  0,  0,  0,  0,-10],
  [-20,-10,-10, -5, -5,-10,-10,-20],
];

const KING_MID_TABLE = [
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-20,-30,-30,-40,-40,-30,-30,-20],
  [-10,-20,-20,-20,-20,-20,-20,-10],
  [20,  20,  0,  0,  0,  0, 20, 20],
  [20,  30, 10,  0,  0, 10, 30, 20],
];

const TABLES: Record<string, number[][]> = {
  p: PAWN_TABLE,
  n: KNIGHT_TABLE,
  b: BISHOP_TABLE,
  r: ROOK_TABLE,
  q: QUEEN_TABLE,
  k: KING_MID_TABLE,
};

// ─── Static evaluation (always from White's perspective) ─────────────────────

const evaluateBoard = (game: Chess): number => {
  if (game.isCheckmate()) {
    // The side to move is in checkmate, so they lost
    return game.turn() === 'w' ? -Infinity : Infinity;
  }
  if (game.isDraw()) return 0;

  let score = 0;
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (!piece) continue;

      const baseValue = PIECE_VALUES[piece.type] ?? 0;
      const table = TABLES[piece.type];

      // For White, row 0 is rank 8 (their back rank visually), but
      // piece-square tables are written rank-1→rank-8 from white's view,
      // so white reads bottom-up (7 - row) and black reads top-down (row).
      const tableRow = piece.color === 'w' ? 7 - row : row;
      const tableCol = piece.color === 'w' ? col : 7 - col;
      const positional = table ? table[tableRow][tableCol] : 0;

      const total = baseValue + positional;
      score += piece.color === 'w' ? total : -total;
    }
  }

  return score;
};

// ─── Minimax with alpha-beta (score always from White's perspective) ──────────

const minimax = (
  game: Chess,
  depth: number,
  alpha: number,
  beta: number,
  isMaximizing: boolean, // true = White to move
): number => {
  if (depth === 0 || game.isGameOver()) {
    return evaluateBoard(game);
  }

  const moves = game.moves({ verbose: true });

  if (isMaximizing) {
    let best = -Infinity;
    for (const move of moves) {
      game.move(move);
      best = Math.max(best, minimax(game, depth - 1, alpha, beta, false));
      game.undo();
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const move of moves) {
      game.move(move);
      best = Math.min(best, minimax(game, depth - 1, alpha, beta, true));
      game.undo();
      beta = Math.min(beta, best);
      if (beta <= alpha) break;
    }
    return best;
  }
};

// ─── Pick best move ───────────────────────────────────────────────────────────

const getBestMove = (game: Chess, difficulty: Difficulty): Move | null => {
  const moves = game.moves({ verbose: true });
  if (moves.length === 0) return null;

  const depthMap: Record<Difficulty, number> = {
    easy: 1,
    medium: 3,
    hard: 4,
  };

  const depth = depthMap[difficulty];
  const isWhite = game.turn() === 'w';

  // Easy: 50% random, 50% shallow
  if (difficulty === 'easy' && Math.random() < 0.5) {
    const m = moves[Math.floor(Math.random() * moves.length)];
    return { from: m.from, to: m.to, promotion: m.promotion };
  }

  let bestMove: ChessMove = moves[0];
  let bestValue = isWhite ? -Infinity : Infinity;

  for (const move of moves) {
    game.move(move);
    // After the move, the other side is to move, so isMaximizing flips
    const value = minimax(game, depth - 1, -Infinity, Infinity, !isWhite);
    game.undo();

    if (isWhite ? value > bestValue : value < bestValue) {
      bestValue = value;
      bestMove = move;
    }
  }

  return { from: bestMove.from, to: bestMove.to, promotion: bestMove.promotion };
};

// ─── Stockfish (hard mode only) ───────────────────────────────────────────────

const getStockfishWorkerUrl = () => {
  const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
  const scriptUrl = new URL('stockfish/stockfish.js', baseUrl);
  const wasmUrl = new URL('stockfish/stockfish.wasm', baseUrl);
  scriptUrl.hash = wasmUrl.toString();
  return scriptUrl;
};

const uciToMove = (uciMove: string): Move | null => {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uciMove)) return null;
  return { from: uciMove.slice(0, 2), to: uciMove.slice(2, 4), promotion: uciMove[4] };
};

// A single Stockfish worker is created lazily and kept alive for the whole
// game rather than being spawned and torn down (including a full wasm
// reload + UCI handshake) on every single "hard mode" move.
//
// Requests are serialized through `queueRef` so there is never more than one
// outstanding `go` command at a time — that guarantees an incoming
// `bestmove` line is always unambiguously the answer to the currently
// active request, without needing to correlate ids over the UCI protocol
// (which doesn't support that natively).
const useStockfishWorker = () => {
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef<Promise<void> | null>(null);
  const currentResolveRef = useRef<((move: Move | null) => void) | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const ensureWorker = useCallback((): { worker: Worker; ready: Promise<void> } | null => {
    if (typeof Worker === 'undefined') return null;

    if (!workerRef.current) {
      const worker = new Worker(getStockfishWorkerUrl());
      workerRef.current = worker;

      readyRef.current = new Promise<void>((resolveReady) => {
        worker.onmessage = (event: MessageEvent<string>) => {
          const line = event.data;
          if (line === 'uciok') {
            worker.postMessage('setoption name Skill Level value 20');
            worker.postMessage('setoption name UCI_LimitStrength value false');
            worker.postMessage('setoption name Threads value 1');
            worker.postMessage('setoption name Hash value 16');
            worker.postMessage('isready');
            return;
          }
          if (line === 'readyok') {
            resolveReady();
            return;
          }
          if (line.startsWith('bestmove')) {
            const resolve = currentResolveRef.current;
            currentResolveRef.current = null;
            resolve?.(uciToMove(line.split(' ')[1]));
          }
        };
        worker.onerror = () => {
          const resolve = currentResolveRef.current;
          currentResolveRef.current = null;
          resolve?.(null);
        };
        worker.postMessage('uci');
      });
    }

    return { worker: workerRef.current, ready: readyRef.current! };
  }, []);

  const search = useCallback((game: Chess): Promise<Move | null> => {
    const instance = ensureWorker();
    if (!instance) return Promise.resolve(null);
    const { worker, ready } = instance;
    const fen = game.fen();

    const task = queueRef.current.then(async () => {
      await ready;
      return new Promise<Move | null>((resolve) => {
        currentResolveRef.current = resolve;
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage('go movetime 400 depth 12');

        window.setTimeout(() => {
          if (currentResolveRef.current === resolve) {
            currentResolveRef.current = null;
            resolve(null);
          }
        }, 3000);
      });
    });

    // Keep the queue alive even if this particular request errors/times out,
    // so a bad request doesn't permanently jam future searches.
    queueRef.current = task.catch(() => undefined);
    return task;
  }, [ensureWorker]);

  const terminate = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    readyRef.current = null;
    currentResolveRef.current = null;
    queueRef.current = Promise.resolve();
  }, []);

  return { search, terminate };
};

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useChessEngine = (difficulty: Difficulty = 'medium') => {
  const gameRef = useRef(new Chess());
  const stockfish = useStockfishWorker();
  const [fen, setFen] = useState(gameRef.current.fen());
  const [isGameOver, setIsGameOver] = useState(false);
  const [isCheckmate, setIsCheckmate] = useState(false);
  const [isDraw, setIsDraw] = useState(false);
  const [turn, setTurn] = useState<'w' | 'b'>('w');
  const [history, setHistory] = useState<string[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [suggestedMove, setSuggestedMove] = useState<Move | null>(null);
  const [isHintLoading, setIsHintLoading] = useState(false);

  // Guards against a hint (or reset) racing with an in-flight computation
  // (e.g. clicking "Try Again" while a hint or AI move is still being solved).
  const requestIdRef = useRef(0);

  const updateGameState = useCallback(() => {
    const game = gameRef.current;
    setFen(game.fen());
    setIsGameOver(game.isGameOver());
    setIsCheckmate(game.isCheckmate());
    setIsDraw(game.isDraw());
    setTurn(game.turn() as 'w' | 'b');
    setHistory(game.history());
  }, []);

  const makeMove = useCallback((move: Move): boolean => {
    try {
      const result = gameRef.current.move(move);
      if (result) { updateGameState(); return true; }
      return false;
    } catch { return false; }
  }, [updateGameState]);

  const makePlayerMove = useCallback((move: Move): boolean => {
    if (gameRef.current.turn() !== 'w' || isGameOver) return false;
    return makeMove(move);
  }, [makeMove, isGameOver]);

  const makeAIMove = useCallback(async (): Promise<boolean> => {
    if (gameRef.current.turn() !== 'b' || isGameOver) return false;

    const requestId = ++requestIdRef.current;
    setIsThinking(true);
    const delay = difficulty === 'hard' ? 0 : 300 + Math.random() * 400;
    await new Promise(resolve => setTimeout(resolve, delay));

    const bestMove = difficulty === 'hard'
      ? await stockfish.search(gameRef.current) ?? getBestMove(gameRef.current, difficulty)
      : getBestMove(gameRef.current, difficulty);

    // If a reset happened while we were thinking, don't apply a stale move.
    if (requestId !== requestIdRef.current) {
      setIsThinking(false);
      return false;
    }

    setIsThinking(false);
    if (bestMove) return makeMove(bestMove);
    return false;
  }, [makeMove, difficulty, isGameOver]);

  const getLegalMoves = useCallback((square: string): string[] => {
    const moves = gameRef.current.moves({ square: square as Square, verbose: true });
    return moves.map(m => m.to);
  }, []);

  // Hint uses a capped depth so it never triggers the same (potentially
  // multi-second) full-width search as the "hard" AI opponent, which would
  // otherwise block the main thread and make the button look unresponsive.
  // The computation is also deferred a tick so a loading state can render
  // first, and results are dropped if the game was reset in the meantime.
  const showSuggestedMove = useCallback(() => {
    if (gameRef.current.isGameOver()) return;

    const requestId = ++requestIdRef.current;
    const hintDifficulty: Difficulty = difficulty === 'hard' ? 'medium' : difficulty;

    setIsHintLoading(true);
    setSuggestedMove(null);

    window.setTimeout(() => {
      if (requestId !== requestIdRef.current) return; // superseded (e.g. reset)

      const hint = getBestMove(gameRef.current, hintDifficulty);
      setIsHintLoading(false);
      setSuggestedMove(hint);

      window.setTimeout(() => {
        setSuggestedMove(prev => (requestId === requestIdRef.current ? null : prev));
      }, 3000);
    }, 0);
  }, [difficulty]);

  const resetGame = useCallback(() => {
    requestIdRef.current++; // invalidate any in-flight hint/AI computation
    gameRef.current.reset();
    updateGameState();
    setSuggestedMove(null);
    setIsHintLoading(false);
  }, [updateGameState]);

  const undoMove = useCallback(() => {
    gameRef.current.undo();
    gameRef.current.undo();
    updateGameState();
  }, [updateGameState]);

  useEffect(() => {
    if (turn === 'b' && !isGameOver) {
      makeAIMove();
    }
  }, [turn, isGameOver, makeAIMove]);

  // The worker is kept alive across moves for performance (see
  // useStockfishWorker above), so it must be explicitly torn down when this
  // component unmounts — e.g. when the chess gate is replaced by the
  // portfolio — rather than relying on per-move termination.
  useEffect(() => {
    return () => stockfish.terminate();
  }, [stockfish.terminate]);

  return {
    fen,
    isGameOver,
    isCheckmate,
    isDraw,
    turn,
    history,
    isThinking,
    suggestedMove,
    isHintLoading,
    makePlayerMove,
    makeAIMove,
    getLegalMoves,
    showSuggestedMove,
    resetGame,
    undoMove,
  };
};