/*
 * Copyright (C) 2026 Misha Nasledov <misha@nasledov.com>
 *
 * SPDX-License-Identifier: MIT
 */

export interface FlowFinding
{
    code: string;
    level: 'error' | 'warning';
    /** `file:line:column` of the flow file, or the picture's path. */
    where: string | null;
    message: string;
}

export interface FlowPicture
{
    name: string;
    width: number;
    theme: 'light' | 'dark';
    textSize: number;
    failed?: string | null;
    doubts?: string[];
}

export interface FlowCheckOptions
{
    /** Folders, or for a check without files, the pictures a run would make. */
    shots: string | ({ label: string; dir: string } | { label: string; pictures: FlowPicture[] })[];
    /** Screens without their pictures are warnings. */
    draft?: boolean;
}

export interface FlowCheck { errors: FlowFinding[]; warnings: FlowFinding[]; screens: number; arrows: number; text: string }

/** A flow file's path, or the flow as an object, checked against its pictures. */
export function checkFlow (flow: string | object, options: FlowCheckOptions): Promise<FlowCheck>;
