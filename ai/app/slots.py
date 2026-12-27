import json
from typing import Dict, List

import psycopg
from psycopg.types.json import Jsonb


class PostgresSlotStore:
    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    def load(self, user_id: int, chat_id: int) -> Dict[str, str]:
        with psycopg.connect(self.database_url) as connection:
            row = connection.execute(
                """
                SELECT s.slots
                FROM chats c
                LEFT JOIN chat_slots s ON s.chat_id = c.id
                WHERE c.id = %s AND c.user_id = %s AND c.archived = false
                """,
                (chat_id, user_id),
            ).fetchone()
        if row is None:
            raise LookupError("Chat is not owned by the authenticated user")
        slots = row[0]
        if slots is None:
            return {}
        return json.loads(slots) if isinstance(slots, str) else slots

    def save(self, chat_id: int, slots: Dict[str, str]) -> None:
        with psycopg.connect(self.database_url) as connection:
            connection.execute(
                """
                INSERT INTO chat_slots (chat_id, slots, updated_at)
                VALUES (%s, %s, now())
                ON CONFLICT (chat_id)
                DO UPDATE SET slots = EXCLUDED.slots, updated_at = now()
                """,
                (chat_id, Jsonb(slots)),
            )

    def load_history(self, user_id: int, chat_id: int, current_message: str) -> List[str]:
        """Texts of earlier messages of this chat (without the message being answered).

        Java saves the user's message before calling us, so the last row is the
        current message; it is dropped. Used only to estimate what an ordinary
        chat (which re-sends the whole history every time) would have cost.
        """
        with psycopg.connect(self.database_url) as connection:
            rows = connection.execute(
                """
                SELECT m.role, m.content
                FROM messages m JOIN chats c ON c.id = m.chat_id
                WHERE m.chat_id = %s AND c.user_id = %s
                ORDER BY m.created_at, m.id
                """,
                (chat_id, user_id),
            ).fetchall()
        if rows and rows[-1][0] == "user" and rows[-1][1] == current_message:
            rows = rows[:-1]
        return [content for _, content in rows]
