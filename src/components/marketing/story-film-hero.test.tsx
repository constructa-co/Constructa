import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { StoryFilmHero } from './story-film-hero';

describe('StoryFilmHero', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_STORY_FILM_INTRO_PREVIEW', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reserves an honest text story with a closed-applications caption', () => {
    const html = renderToStaticMarkup(<StoryFilmHero />);
    expect(html).toContain('Constructa story');
    expect(html).toContain('Bring your brief, estimate, programme and proposal together.');
    expect(html).toContain('Applications are not open yet.');
  });

  it('does not offer playback of the old invitation or change collection', () => {
    const html = renderToStaticMarkup(<StoryFilmHero />);
    expect(html).not.toMatch(/<video|<audio|<form|<dialog/);
    expect(html).not.toContain('Watch the 40-second story');
  });

  it('keeps the obsolete intro preview flag from exposing the old film', () => {
    vi.stubEnv('NEXT_PUBLIC_STORY_FILM_INTRO_PREVIEW', '1');
    const html = renderToStaticMarkup(<StoryFilmHero />);
    expect(html).not.toContain('Preview one-time intro');
    expect(html).toContain('Applications are not open yet.');
  });
});

describe('closed-applications story', () => {
  it.each(['', '1'])('never loads the contradictory legacy poster or film when intro preview is %s', preview => {
    vi.stubEnv('NEXT_PUBLIC_STORY_FILM_INTRO_PREVIEW', preview);
    const html = renderToStaticMarkup(<StoryFilmHero />);
    expect(html).toContain('Applications are not open yet.');
    expect(html).toContain('Good work. Clearly priced. Better presented.');
    expect(html).not.toMatch(/<video|constructa-story-poster|constructa-story-720p|constructa-story-1080p|Watch the 40-second story/);
    expect(html).not.toContain('Apply to the founding cohort');
    expect(html).not.toMatch(/<form|autoplay|autoPlay/);
  });
});
