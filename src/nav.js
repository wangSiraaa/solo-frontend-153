// src/nav.js — 视图重绘总线，避免视图模块与路由器循环依赖
let rerenderFn = () => {};
export const setRerender = (fn) => { rerenderFn = fn; };
export const rerender = () => rerenderFn();
