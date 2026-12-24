// Sessions written into a profile's store as Hermes writes them, for the probes that read them back (#3534, #3558): Python the
// Engine's own interpreter runs, over the storage interface of its release (persistence_assembly.py). The script given finds
// `db` (the store), `at` and `session`, and what it prints is the answer, as JSON.
import {docker,engine,sleep} from './engine.mjs';

const prelude=profile=>`
import json, sqlite3, sys, time
from contextlib import closing
from pathlib import Path
from persistence_assembly import open_persistence, profile_scope
from persistence.conversation.lineage import CompressionChild
from persistence.conversation.messages import NewMessage, TranscriptRead, TranscriptView
from persistence.conversation.sessions import NewSession, SessionLineageKind
HOME = Path('/opt/data/profiles/${profile}')
held = open_persistence(profile_scope(home=HOME))
def written(row):
    return NewMessage(**{**row, 'tool_calls': tuple(row.get('tool_calls') or ())})
class db:
    @staticmethod
    def create_session(sid, source, parent_session_id=None, mark=False):
        held.sessions.create(NewSession(session_id=sid, source=source, parent_session_id=parent_session_id,
            lineage_kind=SessionLineageKind.DELEGATE if mark else SessionLineageKind.NONE))
    @staticmethod
    def append_message(sid, role, content, **more):
        held.messages.append(sid, written({'role': role, 'content': content, **more}))
    @staticmethod
    def append_messages_batch(sid, rows):
        held.messages.append_batch(sid, [written(row) for row in rows])
    @staticmethod
    def newest(sid, limit):
        read = TranscriptRead(view=TranscriptView.ACTIVE, limit=limit, latest=True)
        rows = [row.as_wire_row() for row in held.messages.read_transcript(sid, read)]
        return [{key: row[key] for key in ('role', 'content', 'timestamp', 'message_uid')} for row in rows]
    @staticmethod
    def compress(parent, child, messages):
        held.lineage.publish_compression_child(parent, CompressionChild(session_id=child, source='tui'),
            [written(row) for row in messages], require_compression_lease=False)
    @staticmethod
    def rows(sql, values=()):
        with closing(sqlite3.connect(f'file:{HOME}/state.db?mode=ro', uri=True, timeout=30)) as conn:
            return conn.execute(sql, values).fetchall()
def at(session):
    # Each session made starts after every one before it, across a probe's phases. No verb of the interface sets a start.
    with closing(sqlite3.connect(HOME / 'state.db', timeout=30)) as conn, conn:
        conn.execute('UPDATE sessions SET started_at = (SELECT MAX(started_at) + 1 FROM sessions) WHERE id = ?', (session,))
def session(sid, source='tui', parent=None, mark=False, rows=0, label=None):
    db.create_session(sid, source, parent_session_id=parent, mark=mark)
    at(sid)
    if rows:
        db.append_messages_batch(sid, [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': f'{label or sid}-{n:03d}'} for n in range(rows)])
    return sid
`;

/** @param {string} profile */
export const storeOf=profile=>async(script,...args)=>{
 const answer=JSON.parse(docker('exec','-u','10000','-w','/opt/hermes',engine.container,'/opt/hermes/.venv/bin/python','-c',`${prelude(profile)}
${script}
held.close()
`,...args));
 // A store that takes seconds holds Node: a moment for it to see the sockets the Engine closed meanwhile, or the next read
 // goes out on one and fails.
 await sleep(50);
 return answer;
};
