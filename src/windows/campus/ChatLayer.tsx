/* ChatLayer — what everyone's saying (chat.ts), over the picture: a bubble
   for each, over whoever said it (ChatPlaces.tsx keeps them there), and the
   box you write in, over you. */

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { chat, chatVersion, closeChat, openChat, overHeads, say, subscribeChat, YOU } from './chat';
import { ghostOf } from './ghosts';
import { campusRoom } from './gotNext';
import { CHAT_MOST } from './onlineProtocol';

/** `others`: whether you want to see what anybody else says (`aloud`: and nothing else on screen's reading it out); `overhead`: whether what's said goes over people's heads (not at the chess table, where they're out of the picture and it'd be over the board: it's down the side); `onDone`: the box is away, and the keys are the game's again */
export function ChatLayer({ others, aloud, overhead, touch, onDone }: { others: boolean; aloud: boolean; overhead: boolean; touch: boolean; onDone: () => void }) {
  useSyncExternalStore(subscribeChat, chatVersion);
  const speaking = [...new Set([...chat.said.map((s) => s.id), ...chat.writing])].filter((id) => id !== YOU && others && overhead);
  const theirs = chat.said.filter((s) => s.id !== YOU);
  const latest = theirs[theirs.length - 1];
  const yours = overhead ? chat.said.filter((s) => s.id === YOU) : [];
  const nameOf = (id: number) => {
    const { name } = ghostOf(chat.said.find((s) => s.id === id)?.look ?? campusRoom?.peers.get(id)?.look ?? 0);
    return `${name} ghost`;
  };
  return (
    <div className="campus-chat">
      <p className="campus-chat-heard" role="log" aria-live="polite">
        {others && aloud && latest && `${nameOf(latest.id)}: ${latest.text}`}
      </p>
      {speaking.map((id) => {
        const look = chat.said.find((s) => s.id === id)?.look ?? campusRoom?.peers.get(id)?.look ?? 0;
        return (
          <Over key={id} id={id} glow={ghostOf(look).glow}>
            <span className="campus-say-who">
              {nameOf(id)} <span className="campus-say-far" />
            </span>
            {chat.said.map((s) => s.id === id && <p key={s.n}>{s.text}</p>)}
            {chat.writing.has(id) && (
              <p className="campus-say-dots">
                <i />
                <i />
                <i />
              </p>
            )}
          </Over>
        );
      })}
      {(yours.length > 0 || chat.open || chat.note) && (
        <Over id={YOU} glow="#ffc72c">
          {yours.map((s) => (
            <p key={s.n}>{s.text}</p>
          ))}
          {chat.note && (
            <span className="campus-say-note" role="status">
              {chat.note}
            </span>
          )}
          {chat.open && <Box touch={touch} onDone={onDone} />}
        </Over>
      )}
    </div>
  );
}

/** Over one head: the scene moves it (ChatPlaces.tsx) */
function Over({ id, glow, children }: { id: number; glow: string; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const now = el.current!;
    overHeads.set(id, now);
    return () => {
      if (overHeads.get(id) === now) overHeads.delete(id);
    };
  }, [id]);
  // (out of the picture till it's been put somewhere)
  return (
    <div ref={el} className="campus-say" data-you={id === YOU || undefined} style={{ '--glow': glow, transform: 'translate(-9999px, 0)' } as React.CSSProperties}>
      {children}
    </div>
  );
}

function Box({ touch, onDone }: { touch: boolean; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(chat.draft);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);
  const done = (draft: string) => {
    closeChat(draft);
    onDone();
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        say(text);
        done('');
      }}
      // (what's typed isn't the game's)
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          done('');
        }
      }}
      onKeyUp={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <input
        ref={input}
        value={text}
        maxLength={CHAT_MOST}
        placeholder={campusRoom ? 'Say something to everyone here' : 'Say something'}
        aria-label="Say something to everyone on campus"
        enterKeyHint="send"
        autoComplete="off"
        spellCheck={!touch}
        onChange={(e) => {
          chat.draft = e.target.value;
          setText(e.target.value);
        }}
        // (clicked away: it's kept for when you come back to it)
        onBlur={() => closeChat(text)}
      />
      {touch && (
        // (pressed without taking the box's focus, which would put it away first)
        <button type="submit" className="mac-button default" onPointerDown={(e) => e.preventDefault()}>
          Send
        </button>
      )}
    </form>
  );
}

/** The button for it, where there are no keys: there when there's anyone to hear you */
export function ChatButton({ className }: { className: string }) {
  useSyncExternalStore(subscribeChat, chatVersion);
  if (!chat.company) return null;
  return (
    <button type="button" className={className} aria-label="Chat" title="Chat" onClick={openChat}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
        <path d="M2.5 3h11v7.5H8L5 13.2v-2.7H2.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
