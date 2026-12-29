"""
FastAPI Interactive Game & Betting Backend Service
Connects to PostgreSQL (immutable double-entry ledger) and Redis (room state/TTL).
Built with Ancient Intelligence
"""

from __future__ import annotations

import json
import os
import uuid
from typing import Optional

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from game_engine import (
    PLATFORM_FEE_BPS,
    Bet,
    GameSession,
    GameStatus,
    GameType,
    generate_server_seed,
    settle_session,
)

app = FastAPI(
    title="Video Chat Platform - Game & Betting Backend",
    version="1.0.0",
)

# In-memory fallback store for local development; replace with PostgreSQL/Redis in production
GAMES: dict[str, GameSession] = {}
IDEMPOTENCY_KEYS: set[str] = set()
ACTIVE_CONNECTIONS: dict[str, list[WebSocket]] = {}


class CreateGameRequest(BaseModel):
    room_id: str
    host_user_id: str
    game_type: GameType
    client_seed: str = Field(default_factory=lambda: uuid.uuid4().hex[:16])


class JoinGameRequest(BaseModel):
    opponent_user_id: str


class PlaceBetRequest(BaseModel):
    user_id: str
    amount_minor: int = Field(gt=0, description="Amount in minor units (tokens or USD cents)")
    currency: str = Field(pattern="^(TOKENS|USD)$")
    selection: str
    idempotency_key: str


def serialize_public(session: GameSession) -> dict:
    """Hides raw server_seed until the session is settled."""
    return {
        "game_id": session.game_id,
        "room_id": session.room_id,
        "game_type": session.game_type.value,
        "host_user_id": session.host_user_id,
        "opponent_user_id": session.opponent_user_id,
        "status": session.status.value,
        "server_seed_hash": session.server_seed_hash,
        "server_seed": session.server_seed if session.status == GameStatus.SETTLED else None,
        "client_seed": session.client_seed,
        "nonce": session.nonce,
        "platform_fee_bps": PLATFORM_FEE_BPS,
        "bets": [b.__dict__ for b in session.bets],
        "outcome": session.outcome,
        "winner_user_id": session.winner_user_id,
        "payout": session.payout.__dict__ if session.payout else None,
        "created_at": session.created_at,
        "settled_at": session.settled_at,
    }


async def broadcast(game_id: str, payload: dict) -> None:
    conns = ACTIVE_CONNECTIONS.get(game_id, [])
    dead: list[WebSocket] = []
    for ws in conns:
        try:
            await ws.send_text(json.dumps(payload))
        except Exception:
            dead.append(ws)
    for ws in dead:
        conns.remove(ws)


@app.get("/healthz")
async def healthz() -> dict:
    return {
        "status": "ok",
        "service": "video-chat-game-backend",
        "platform_fee_bps": PLATFORM_FEE_BPS,
        "database_configured": bool(os.getenv("DATABASE_URL")),
        "redis_configured": bool(os.getenv("REDIS_URL")),
    }


@app.post("/api/games/create")
async def create_game(req: CreateGameRequest) -> dict:
    raw_seed, seed_hash = generate_server_seed()
    game_id = str(uuid.uuid4())
    session = GameSession(
        game_id=game_id,
        room_id=req.room_id,
        game_type=req.game_type,
        host_user_id=req.host_user_id,
        status=GameStatus.WAITING_FOR_OPPONENT,
        server_seed_hash=seed_hash,
        server_seed=raw_seed,
        client_seed=req.client_seed,
    )
    GAMES[game_id] = session
    return serialize_public(session)


@app.post("/api/games/{game_id}/join")
async def join_game(game_id: str, req: JoinGameRequest) -> dict:
    session = GAMES.get(game_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game not found")
    if session.status != GameStatus.WAITING_FOR_OPPONENT:
        raise HTTPException(status_code=409, detail="Game is not open to join")
    session.opponent_user_id = req.opponent_user_id
    session.status = GameStatus.BETTING_OPEN
    data = serialize_public(session)
    await broadcast(game_id, {"event": "player_joined", "game": data})
    return data


@app.post("/api/games/{game_id}/bet")
async def place_bet(game_id: str, req: PlaceBetRequest) -> dict:
    if req.idempotency_key in IDEMPOTENCY_KEYS:
        raise HTTPException(status_code=409, detail="Duplicate idempotency_key")
    session = GAMES.get(game_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game not found")
    if session.status not in (GameStatus.WAITING_FOR_OPPONENT, GameStatus.BETTING_OPEN):
        raise HTTPException(status_code=409, detail="Betting is closed for this game")

    bet = Bet(
        bet_id=str(uuid.uuid4()),
        user_id=req.user_id,
        amount_minor=req.amount_minor,
        currency=req.currency,
        selection=req.selection,
        idempotency_key=req.idempotency_key,
    )
    session.bets.append(bet)
    IDEMPOTENCY_KEYS.add(req.idempotency_key)
    data = serialize_public(session)
    await broadcast(game_id, {"event": "bet_placed", "bet": bet.__dict__, "game": data})
    return data


@app.post("/api/games/{game_id}/resolve")
async def resolve_game(game_id: str) -> dict:
    session = GAMES.get(game_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game not found")
    try:
        settle_session(session)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    data = serialize_public(session)
    await broadcast(game_id, {"event": "game_settled", "game": data})
    return data


@app.get("/api/games/{game_id}")
async def get_game(game_id: str) -> dict:
    session = GAMES.get(game_id)
    if not session:
        raise HTTPException(status_code=404, detail="Game not found")
    return serialize_public(session)


@app.websocket("/ws/games/{game_id}")
async def game_websocket(websocket: WebSocket, game_id: str) -> None:
    await websocket.accept()
    ACTIVE_CONNECTIONS.setdefault(game_id, []).append(websocket)
    try:
        if game_id in GAMES:
            await websocket.send_text(json.dumps({"event": "snapshot", "game": serialize_public(GAMES[game_id])}))
        while True:
            _ = await websocket.receive_text()
    except WebSocketDisconnect:
        if websocket in ACTIVE_CONNECTIONS.get(game_id, []):
            ACTIVE_CONNECTIONS[game_id].remove(websocket) 