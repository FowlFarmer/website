import React, { useEffect, useState } from 'react';
import './coffeeChats.css';
import { authHeaders } from '../privateAuth.js';

// Popup coffee chats: one afternoon of 15 minute slots, booked through api/coffee.py, which holds
// the times and the cap. Only the end is repeated here: after it, the widget is gone from the page.
const ENDS = Date.parse('2026-12-29T02:00:00Z');
const HOST = 'zhong.li'; // on Discord, where the calls are
const PACIFIC = 'America/Los_Angeles';

const clock = (start, options) => new Date(start)
  .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: PACIFIC, ...options });
const pacific = (start) => clock(start).toLowerCase();
// The visitor's own time, when their clock doesn't read Pacific.
const local = (start) => {
  const theirs = clock(start, { timeZone: undefined }).toLowerCase();
  return theirs === pacific(start) ? '' : ` (${theirs} your time)`;
};

const PROBLEMS = {
  taken: 'someone just took that one. pick another?',
  already_booked: "you've already got a slot!",
  bad_linkedin: 'that needs to be your linkedin profile link, like linkedin.com/in/you.',
  bad_discord: "that doesn't look like a discord username.",
  full: 'the last spot just went, sorry!',
};

function calendarLink({ start, name }, minutes) {
  const stamp = (time) => new Date(time).toISOString().replace(/[-:]|\.\d+/g, '');
  const from = Date.parse(start);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: `coffee chat: ${name} + theodore`,
    dates: `${stamp(from)}/${stamp(from + minutes * 60000)}`,
    details: `on discord: ${HOST} will call you`,
  })}`;
}

function Chats() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [slot, setSlot] = useState(null);
  const [name, setName] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [discord, setDiscord] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [booked, setBooked] = useState(null);

  useEffect(() => {
    const stop = new AbortController();
    fetch('/api/coffee', { headers: authHeaders(), signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setData)
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, []);

  const book = async (event) => {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      const r = await fetch('/api/coffee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot, name, linkedin, discord }),
      });
      const answer = await r.json();
      if (answer.slots) setData((old) => ({ ...old, ...answer }));
      if (r.ok) {
        setBooked({ start: slot, name: name.trim() });
      } else {
        setProblem(PROBLEMS[answer.error] ?? "that didn't go through. try again?");
        if (answer.error === 'taken' || answer.error === 'full') setSlot(null);
      }
    } catch {
      setProblem("that didn't go through. try again?");
    }
    setBusy(false);
  };

  const full = data?.left === 0;
  let view;
  if (failed) {
    view = <p className="coffee-line">the times aren&rsquo;t loading. message me on discord instead: {HOST}</p>;
  } else if (booked) {
    view = (
      <div className="coffee-done" role="status">
        <p className="coffee-big">see you at {pacific(booked.start)}!</p>
        <p className="coffee-line">mon, dec 28, pacific time{local(booked.start)}</p>
        <p className="coffee-line">i&rsquo;ll call you on discord. add me so it goes through: <strong>{HOST}</strong></p>
        <a className="coffee-go" href={calendarLink(booked, data.minutes)} target="_blank" rel="noopener noreferrer">add to google calendar</a>
      </div>
    );
  } else if (slot) {
    view = (
      <form className="coffee-form" onSubmit={book}>
        <p className="coffee-line">
          <strong>{pacific(slot)}</strong>{local(slot)}
          <button type="button" className="coffee-back" onClick={() => { setSlot(null); setProblem(''); }}>change</button>
        </p>
        <input aria-label="Your name" placeholder="name" autoComplete="name" required maxLength={80} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Your LinkedIn profile link" placeholder="linkedin.com/in/you" inputMode="url" autoCapitalize="none" spellCheck={false} required maxLength={300} value={linkedin} onChange={(e) => setLinkedin(e.target.value)} />
        <input aria-label="Your Discord username" placeholder="discord username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={33} value={discord} onChange={(e) => setDiscord(e.target.value)} />
        <p className="coffee-line">i&rsquo;ll call you on discord at your time.</p>
        <button type="submit" className="coffee-go" disabled={busy}>{busy ? 'booking…' : 'book it'}</button>
      </form>
    );
  } else {
    view = (
      <div className="coffee-slots" aria-busy={!data}>
        {(data?.slots ?? Array.from({ length: 20 }, () => null)).map((s, index) => (
          <button
            key={s?.start ?? index} type="button" disabled={!s?.open || full}
            aria-label={s ? `${pacific(s.start)}${s.open && !full ? '' : ', unavailable'}` : 'loading'}
            onClick={() => { setSlot(s.start); setProblem(''); }}
          >
            {s ? pacific(s.start).replace(/\s?[ap]m/, '') : ''}
          </button>
        ))}
      </div>
    );
  }

  return (
    <section className="coffee" aria-label="Popup coffee chats">
      <header>
        <img src="/contact/coffee-sticker.svg" alt="popup coffee chats" width="156" height="142" draggable="false" />
        <p>
          mon, dec 28<br />1&ndash;6 pm pacific, 15 min<br />
          <span>{!data ? '\u00a0' : full ? 'all booked, thank you!' : `${data.left} ${data.left === 1 ? 'spot' : 'spots'} left`}</span>
        </p>
      </header>
      {view}
      {problem && <p className="coffee-line coffee-problem" role="alert">{problem}</p>}
      {data?.bookings?.length > 0 && (
        <ul className="coffee-booked">
          {data.bookings.map((b) => (
            <li key={b.start}><span>{pacific(b.start)}</span> {b.name} <a href={`https://www.linkedin.com/in/${encodeURIComponent(b.linkedin)}`} target="_blank" rel="noopener noreferrer">linkedin</a> discord: {b.discord}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function CoffeeChats() {
  return Date.now() < ENDS ? <Chats /> : null;
}
