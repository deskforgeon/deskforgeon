// 便签的待办清单（用户 2026-12-19）。和记事本一样打字：回车加下一项，空的一项按退格删掉，上下键换行；按住一行空白处或 ⠿ 拖动排序；完成的沉底。
import { el } from './dom.mjs';
import { sortable } from './places.mjs';
import { ordered, MAX_ITEMS, MAX_TEXT } from '../core/notes.mjs';

const newId = () => Math.random().toString(36).slice(2, 10);

export function todoList({ t, items: start, save }) {
  let items = ordered(start.map((x) => ({ ...x }))); let clearing = false;
  const box = el('div', { class: 'todo' }); const push = () => save({ items });
  const focus = (id, end = true) => { const i = box.querySelector(`.todo-r[data-id="${id}"] .tx`); if (i) { i.focus(); const n = end ? i.value.length : 0; i.setSelectionRange(n, n); } };
  const stop = (e) => e.stopPropagation(); // 在输入框、勾选框里按下是打字、勾选，不是拖动
  function key(e, x) {
    if (e.isComposing || e.keyCode === 229) return; // 输入法正在选字时的回车不算
    const view = ordered(items), k = view.indexOf(x);
    if (e.key === 'Enter') { e.preventDefault(); if (items.length >= MAX_ITEMS) return; const y = { id: newId(), text: '', done: false }; items.splice(items.indexOf(x) + 1, 0, y); push(); render(); focus(y.id); }
    else if (e.key === 'Backspace' && !x.text) { e.preventDefault(); const prev = view[k - 1]; items = items.filter((y) => y !== x); push(); render(); if (prev) focus(prev.id); else box.querySelector('.todo-add')?.focus(); }
    else if (e.key === 'ArrowUp' && k > 0) { e.preventDefault(); focus(view[k - 1].id); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (k < view.length - 1) focus(view[k + 1].id); else box.querySelector('.todo-add')?.focus(); }
  }
  function render() {
    const done = items.filter((x) => x.done).length;
    // 没完成的、完成的各一组，各自拖动排序；加一项的输入框在两组之间
    const group = (list) => el('div', { class: 'todo-l' }, list.map((x) => sortable(el('div', { class: `todo-r${x.done ? ' done' : ''}`, title: t('dragSort') },
      el('span', { class: 'hd', 'aria-hidden': 'true' }, '⠿'),
      el('input', { type: 'checkbox', checked: x.done, 'aria-label': `${t('todoDone')} ${x.text}`, onpointerdown: stop, onchange: (e) => { x.done = e.target.checked; push(); render(); } }),
      el('input', { class: 'tx', value: x.text, maxLength: MAX_TEXT, spellcheck: false, 'aria-label': t('todoItem'), onpointerdown: stop, oninput: (e) => { x.text = e.target.value; push(); }, onkeydown: (e) => key(e, x) }),
      el('button', { class: 'mini', title: t('todoDel'), 'aria-label': `${t('todoDel')} ${x.text}`, onclick: () => { items = items.filter((y) => y !== x); push(); render(); } }, '×')), x.id,
    (to) => { const same = items.filter((y) => y.done === x.done && y !== x); same.splice(to, 0, x); const other = items.filter((y) => y.done !== x.done); items = x.done ? [...other, ...same] : [...same, ...other]; push(); render(); })));
    const add = el('input', { class: 'todo-add', placeholder: t('todoAdd'), maxLength: MAX_TEXT, spellcheck: false, 'aria-label': t('todoAdd'),
      onkeydown: (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && add.value.trim() && items.length < MAX_ITEMS) { e.preventDefault(); items.push({ id: newId(), text: add.value.trim(), done: false }); items = ordered(items); push(); render(); box.querySelector('.todo-add').focus(); }
        else if (e.key === 'ArrowUp') { const v = items.filter((y) => !y.done); if (v.length) { e.preventDefault(); focus(v[v.length - 1].id); } } },
      onblur: () => { if (add.value.trim() && items.length < MAX_ITEMS) { items.push({ id: newId(), text: add.value.trim(), done: false }); items = ordered(items); push(); render(); } } });
    // 清除已完成：点两次才清（没有撤销）
    const clear = done ? el('button', { class: `lnk todo-clear${clearing ? ' danger' : ''}`, onclick: () => { if (!clearing) { clearing = true; render(); setTimeout(() => { if (clearing) { clearing = false; render(); } }, 4000); return; } clearing = false; items = items.filter((x) => !x.done); push(); render(); } }, clearing ? t('todoClearSure', { n: done }) : t('todoClear', { n: done })) : null;
    box.replaceChildren(group(items.filter((x) => !x.done)), add, done ? group(items.filter((x) => x.done)) : '', clear || '');
  }
  render(); return box;
}
