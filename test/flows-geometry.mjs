/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

/*
 * What no drawing of a flow may do, asked of a layout.
 */

/* Touching isn't over. */
const SLACK = 0.5;
/* How far a label may be from its line. */
const NEAR = 24;

const over = (a, b) => a.x + SLACK < b.x + b.w && b.x + SLACK < a.x + a.w && a.y + SLACK < b.y + b.h && b.y + SLACK < a.y + a.h;
const inside = (a, b) => a.x >= b.x - SLACK && a.y >= b.y - SLACK && a.x + a.w <= b.x + b.w + SLACK && a.y + a.h <= b.y + b.h + SLACK;

/* Whether the segment goes through the box's inside, by clipping it to it. */
const through = ([x1, y1], [x2, y2], box) =>
{
    let from = 0, to = 1;
    for (const [p, q] of [[x1 - x2, x1 - box.x - SLACK], [x2 - x1, box.x + box.w - SLACK - x1],
        [y1 - y2, y1 - box.y - SLACK], [y2 - y1, box.y + box.h - SLACK - y1]])
        if (p === 0)
        {
            if (q < 0)
                return false;
        }
        else if (p < 0)
            from = Math.max(from, q / p);
        else
            to = Math.min(to, q / p);
    return from < to;
};

const onBorder = ([x, y], b) => x >= b.x - SLACK && x <= b.x + b.w + SLACK && (Math.abs(y - b.y) <= SLACK || Math.abs(y - b.y - b.h) <= SLACK);

export const problems = ({ width, height, boxes, arrows }) =>
{
    const found = [], page = { x: 0, y: 0, w: width, h: height };
    const byId = new Map(boxes.map((b) => [b.id, b]));
    const name = (a) => `${a.from} -> ${a.to} "${a.label.lines.map((l) => l.text).join(' ')}"`;

    for (const [n, a] of boxes.entries())
    {
        if (!inside(a, page))
            found.push(`${a.id} is cut`);
        /* A screen is in its group's box, and in no other. */
        if (a.in && !inside(a, byId.get(a.in)))
            found.push(`${a.id} sticks out of ${a.in}`);
        for (const b of boxes.slice(n + 1))
            if (a.in !== b.id && b.in !== a.id && over(a, b))
                found.push(`${a.id} overlaps ${b.id}`);
        for (const part of [a.title, a.note])
            for (const [i, line] of (part?.lines ?? []).entries())
                if (!inside({ x: a.x + part.x, y: a.y + part.y + i * part.size * 1.3, w: line.width, h: part.size * 1.3 }, a))
                    found.push(`${a.id}: "${line.text}" spills`);
        if (a.picture && !inside({ ...a.picture, x: a.x + a.picture.x, y: a.y + a.picture.y }, a))
            found.push(`${a.id}: its picture spills`);
    }
    for (const [n, a] of arrows.entries())
    {
        if (!onBorder(a.points[0], byId.get(a.from)))
            found.push(`${name(a)} doesn't start on its box`);
        if (!onBorder(a.points.at(-1), byId.get(a.to)))
            found.push(`${name(a)} doesn't end on its box`);
        for (const [x, y] of a.points)
            if (!inside({ x, y, w: 0, h: 0 }, page))
                found.push(`${name(a)} leaves the drawing`);
        for (let i = 1; i < a.points.length; i++)
            for (const b of boxes)
                if (through(a.points[i - 1], a.points[i], b))
                    found.push(`${name(a)} goes through ${b.id}`);
        /* A label is read as its line's only if the line comes to it. */
        const near = { x: a.label.x - NEAR, y: a.label.y - NEAR, w: a.label.w + 2 * NEAR, h: a.label.h + 2 * NEAR };
        if (!a.points.some((p, i) => i && through(a.points[i - 1], p, near)))
            found.push(`${name(a)}: its label is off its line`);
        if (!inside(a.label, page))
            found.push(`${name(a)}: its label is cut`);
        for (const b of boxes)
            if (over(a.label, b))
                found.push(`${name(a)}: its label is over ${b.id}`);
        for (const b of arrows.slice(n + 1))
            if (over(a.label, b.label))
                found.push(`the labels of ${name(a)} and ${name(b)} overlap`);
    }
    return found;
};

/* The arrows of the flow a drawing should have and hasn't. */
export const lost = (flow, { arrows }) =>
{
    const alone = new Set(flow.overview);
    const boxOf = new Map(flow.groups.flatMap((g) => g.screens.map((s) => [s.id, alone.has(s.id) ? s.id : g.id])));
    return flow.groups.flatMap((g) => g.screens.flatMap((s) => [...s.go ?? [], ...g.go ?? []]
        .filter((a) => a.diagram !== false && boxOf.get(s.id) !== (boxOf.get(a.to) ?? a.to))
        .filter((a) => !arrows.some((d) => d.from === boxOf.get(s.id) && d.to === (boxOf.get(a.to) ?? a.to)
            && d.by === (a.by ?? 'user') && d.inferred === (a.inferred === true)))
        .map((a) => `${s.id} -> ${a.to}`)));
};
