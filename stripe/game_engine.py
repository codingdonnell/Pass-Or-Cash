"""
Provably Fair Interactive Game & Betting Engine
Built with Ancient Intelligence
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Optional

PLATFORM_FEE_BPS = int(os.getenv("PLATFORM_FEE_BPS", "1000")) # 10% (1000 basis points)
BPS_DENOMINATOR = 10_000


class GameType(str, Enum):
    COIN_FLIP = "coin_flip"
    DICE_ROLL = "dice_roll"
    HIGH_LOW = "high_low"
    ROCK_PAPER_SCISSORS = "rock_paper_scissors"


class GameStatus(str, Enum):
    WAITING_FOR_OPPONENT = "waiting_for_opponent"
    BETTING_OPEN = "betting_open"
    LOCKED = "locked"
    SETTLED = "settled"
    CANCELLED = "cancelled"


@dataclass
class Bet:
    bet_id: str
    user_id: str
    amount_minor: int # tokens or USD cents (BIGINT minor units)
    currency: str # "TOKENS" or "USD"
    selection: str # e.g., "heads"/"tails", "1"-"6", "high"/"low", "rock"/"paper"/"scissors"
    idempotency_key: str
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


@dataclass
class PayoutBreakdown:
    gross_pot_minor: int
    platform_fee_minor: int
    net_payout_minor: int
    fee_bps: int


@dataclass
class GameSession:
    game_id: str
    room_id: str
    game_type: GameType
    host_user_id: str
    status: GameStatus
    server_seed_hash: str
    server_seed: str # revealed only after settlement
    client_seed: str
    nonce: int = 0
    opponent_user_id: Optional[str] = None
    bets: list[Bet] = field(default_factory=list)
    outcome: Optional[dict[str, Any]] = None
    winner_user_id: Optional[str] = None
    payout: Optional[PayoutBreakdown] = None
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    settled_at: Optional[str] = None


def generate_server_seed() -> tuple[str, str]:
    """Returns (raw_server_seed, sha256_commitment_hash)."""
    raw = secrets.token_hex(32)
    commitment = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return raw, commitment


def compute_provably_fair_float(server_seed: str, client_seed: str, nonce: int) -> float:
    """Deterministic HMAC-SHA256 value in [0.0, 1.0)."""
    message = f"{client_seed}:{nonce}".encode("utf-8")
    digest = hmac.new(server_seed.encode("utf-8"), message, hashlib.sha256).hexdigest()
    return int(digest[:13], 16) / float(16**13)


def calculate_payout(gross_pot_minor: int, fee_bps: int = PLATFORM_FEE_BPS) -> PayoutBreakdown:
    """Computes integer-safe platform fee (10% / 1000 bps) and net payout."""
    if gross_pot_minor < 0:
        raise ValueError("gross_pot_minor must be non-negative")
    platform_fee_minor = (gross_pot_minor * fee_bps) // BPS_DENOMINATOR
    net_payout_minor = gross_pot_minor - platform_fee_minor
    return PayoutBreakdown(
        gross_pot_minor=gross_pot_minor,
        platform_fee_minor=platform_fee_minor,
        net_payout_minor=net_payout_minor,
        fee_bps=fee_bps,
    )


def resolve_game_outcome(session: GameSession) -> dict[str, Any]:
    """Determines the outcome for the given game type using the committed seeds."""
    r = compute_provably_fair_float(session.server_seed, session.client_seed, session.nonce)

    if session.game_type == GameType.COIN_FLIP:
        result = "heads" if r < 0.5 else "tails"
        return {"result": result, "roll_float": round(r, 6)}

    if session.game_type == GameType.DICE_ROLL:
        die = int(r * 6) + 1
        return {"result": str(die), "die": die, "roll_float": round(r, 6)}

    if session.game_type == GameType.HIGH_LOW:
        card = int(r * 13) + 1 # 1 (Ace) to 13 (King)
        result = "high" if card >= 8 else "low"
        return {"result": result, "card": card, "roll_float": round(r, 6)}

    if session.game_type == GameType.ROCK_PAPER_SCISSORS:
        choices = ["rock", "paper", "scissors"]
        house_pick = choices[int(r * 3)]
        return {"result": house_pick, "roll_float": round(r, 6)}

    raise ValueError(f"Unsupported game type: {session.game_type}")


def determine_rps_winner(pick_a: str, pick_b: str) -> str:
    """Returns 'a', 'b', or 'draw' for two RPS picks."""
    if pick_a == pick_b:
        return "draw"
    wins = {("rock", "scissors"), ("paper", "rock"), ("scissors", "paper")}
    return "a" if (pick_a, pick_b) in wins else "b"


def settle_session(session: GameSession) -> GameSession:
    """
    Settles bets on a session, computes 10% platform fee, and reveals the server seed.
    For P2P games with two opposing bets, winner receives net pot after 10% fee.
    """
    if session.status == GameStatus.SETTLED:
        return session
    if not session.bets:
        raise ValueError("Cannot settle a game session with no bets")

    outcome = resolve_game_outcome(session)
    session.outcome = outcome
    gross_pot = sum(b.amount_minor for b in session.bets)

    if session.game_type == GameType.ROCK_PAPER_SCISSORS and len(session.bets) == 2:
        b1, b2 = session.bets[0], session.bets[1]
        res = determine_rps_winner(b1.selection.lower(), b2.selection.lower())
        if res == "draw":
            session.winner_user_id = None
            session.payout = PayoutBreakdown(
                gross_pot_minor=gross_pot,
                platform_fee_minor=0,
                net_payout_minor=gross_pot,
                fee_bps=0,
            )
        else:
            session.winner_user_id = b1.user_id if res == "a" else b2.user_id
            session.payout = calculate_payout(gross_pot)
    else:
        winning_selection = outcome["result"]
        winning_bets = [b for b in session.bets if b.selection.lower() == winning_selection]
        if winning_bets:
            session.winner_user_id = winning_bets[0].user_id
            session.payout = calculate_payout(gross_pot)
        else:
            session.winner_user_id = None
            session.payout = calculate_payout(gross_pot)

    session.status = GameStatus.SETTLED
    session.settled_at = datetime.now(timezone.utc).isoformat()
    return session