"use client";
/** Loads the native plugins (a separate chunk the website never requests). */
export const native = () => import("./plugins");
