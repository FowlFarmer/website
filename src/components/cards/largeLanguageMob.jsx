import React, { useEffect, useState } from "react";
import QuestTag from '../experience/QuestIcons.jsx';

const SITE = 'https://llmob.com';

// The newest line of the story and how long it is, from the game itself via api/llmob.py. Until it
// answers, or if it can't, the card simply goes without.
function useStory() {
  const [story, setStory] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/llmob', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((live) => { if (live?.line && Number.isFinite(live.words)) setStory(live); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return story;
}

export default function LargeLanguageMobCard() {
  const story = useStory();
  return (
    <div
      className="glass-effect"
      style={{
        marginTop: "40px",
        width: "90%",
        position: "relative",
        overflow: "hidden",
        padding: "18px 20px",
        boxSizing: "border-box",
      }}
    >
      <QuestTag type="world" />
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
        }}
      >
        <div
          className="roulette-intro"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "18px",
            flex: "1 1 520px",
            minWidth: 0,
          }}
        >
          <a className="mob-picture" href={SITE} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true">
            <img loading="lazy" decoding="async" src="/llmob/mob.webp" alt="" width="538" height="398" />
          </a>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: "0 0 6px", fontWeight: "bold", fontSize: "1.1rem" }}>
              Large Language Mob: what if society was a next token predictor?
            </p>
            <p style={{ margin: 0 }}>
              A social experiment! Strangers on the internet write one story together,
              one word at a time. An AI comes up with the next words, a mob of stick
              people fights over them, and a typewriter eats the winner.
            </p>
          </div>
        </div>

        <div className="roulette-side" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", flex: "0 0 auto" }}>
          <a href={SITE} target="_blank" rel="noopener noreferrer">
            <span className="rounded-button">
              join the mob @ llmob.com
            </span>
          </a>
        </div>
      </div>
      {story && (
        <p className="mob-story">
          <small>the story right now, {story.words.toLocaleString('en-US')} words in</small>
          {story.line}
        </p>
      )}
    </div>
  );
}
