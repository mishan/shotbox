/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

import type { BrowserContext } from 'playwright';

import type { SweepPage, SweepView } from './sweep.mjs';

/** What's not to be compared: gray in the pictures, and listed on the page. */
export interface Mask
{
    /** Playwright's. */
    selector: string;
    reason: string;
}

export interface ShootPage extends Omit<SweepPage, 'ignore'>
{
    mask?: readonly Mask[];
}

export interface ShootOptions
{
    /** A folder for the run; `pictures` and `views.json` in it are replaced. */
    out: string;
    /** [390, 1280] */
    widths?: readonly number[];
    /** 900 */
    height?: number;
    /** ['light'] */
    themes?: readonly ('light' | 'dark')[];
    /** The browser's text size, in percent: [100]. Others need Chromium. */
    textSizes?: readonly number[];
    mask?: readonly Mask[];
    /** What the page's clock says in every picture, the same for both runs:
        2026-01-01T12:00:00Z. `null` leaves the clock alone. */
    time?: string | number | Date | null;
}

export interface ShotView extends SweepView
{
    height: number;
    /** In the run's folder. */
    file: string | null;
    /** Why there's no picture. */
    failed: string | null;
    /** Longer than a picture can be. */
    cut: boolean;
    masks: (Mask & { boxes: { x: number; y: number; width: number; height: number }[] })[];
    /** What makes the picture doubtful: still moving, not loaded, cut short. */
    notes: string[];
}

export interface Shoot
{
    views: ShotView[];
    failed: ShotView[];
    ms: number;
    /** All this for a person. */
    text: string;
}

/** A picture of each page at each width, theme and text size, for
    beforeAfter(). It sets the context's clock, so give it one of its own. */
export function shoot (context: BrowserContext, pages: readonly ShootPage[],
                       options: ShootOptions): Promise<Shoot>;
