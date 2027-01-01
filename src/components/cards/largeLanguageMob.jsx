import React, { useEffect, useRef } from 'react';
import QuestTag from '../experience/QuestIcons.jsx';
import { startSmallMob } from '../mob/smallMob.js';
import '../mob/mob.css';

// The game at llmob.com, with a few of its stick people climbing on each other for a word.
export default function LargeLanguageMobCard() {
  const card = useRef(null);
  useEffect(() => startSmallMob(card.current), []);
  return (
    <div
      ref={card}
      className="glass-effect"
      style={{ marginTop: '40px', width: '90%', position: 'relative', overflow: 'hidden', padding: '18px 20px', boxSizing: 'border-box' }}
    >
      <QuestTag type="world" spacer={false} />
      <div className="mob-card">
        <div className="mob-words">
          <p className="mob-name">Large Language Mob</p>
          <p>What if society was a next token predictor?</p>
        </div>
        <div className="mob-stage" />
        <a href="https://llmob.com" target="_blank" rel="noopener noreferrer">
          <span className="rounded-button">play @ llmob.com</span>
        </a>
      </div>
      <canvas className="mob-canvas" aria-hidden="true" />
    </div>
  );
}
