import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap,
  Handle, Position, MarkerType, useNodesState, useReactFlow,
} from '@xyflow/react'
import flowCss from '@xyflow/react/dist/style.css'

const h = React.createElement
const NS = 'dsh-status-map'
const THEME_KEY = 'dsh-status-map:theme'

const THEME_PRESETS = {
  light: {
    accent: '#3b6fe0', bg: '#f6f8fb', surface: '#ffffff',
    surface2: '#eef1f6', text: '#1f2430', text2: '#5d677a',
  },
  dark: {
    accent: '#6f9dff', bg: '#0f1420', surface: '#1a2130',
    surface2: '#232c3d', text: '#e7ebf3', text2: '#9aa5b8',
  },
}

const DEFAULT_CUSTOM = {
  accent: '#4a65e8', bg: '#10151f', surface: '#1a2130',
  surface2: '#232c3d', text: '#e7ebf3', text2: '#9aa5b8',
}

function validateCustom(custom) {
  const result = Object.assign({}, DEFAULT_CUSTOM)
  for (const key of Object.keys(result)) {
    const value = custom && custom[key]
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) result[key] = value
  }
  return result
}

function readTheme() {
  try {
    const parsed = JSON.parse(localStorage.getItem(THEME_KEY) || 'null')
    if (parsed && typeof parsed === 'object') {
      const mode = ['system', 'light', 'dark', 'custom'].includes(parsed.mode)
        ? parsed.mode : 'system'
      return { mode, custom: validateCustom(parsed.custom) }
    }
  } catch (_error) {
    // Fall through to the default theme.
  }
  return { mode: 'system', custom: validateCustom(null) }
}

function themeVariables(theme) {
  if (theme.mode === 'system') return {}
  const palette = theme.mode === 'custom' ? theme.custom : THEME_PRESETS[theme.mode]
  return {
    '--cm-bg': palette.bg,
    '--cm-surface': palette.surface,
    '--cm-surface2': palette.surface2,
    '--cm-text': palette.text,
    '--cm-text2': palette.text2,
    '--cm-border': palette.text2 + '55',
    '--cm-border2': palette.text2 + '88',
    '--cm-accent': palette.accent,
  }
}

function blockText(block) {
  if (!block || typeof block !== 'object') return ''
  const kind = block.kind || block.type || ''
  if (kind === 'text' || kind === 'reasoning') {
    return typeof block.text === 'string' ? block.text : ''
  }
  if (kind === 'image') return '[image]'
  if (kind === 'tool-call') return String(block.name || '')
  if (typeof block.text === 'string') return block.text
  return ''
}

function textOf(blocks) {
  if (!Array.isArray(blocks)) return ''
  return blocks.map(blockText).filter(Boolean).join('\n')
}

function clip(value, max) {
  const oneLine = String(value || '').replace(/\s+/g, ' ').trim()
  return oneLine.length > max ? oneLine.slice(0, max - 1) + '\u2026' : oneLine
}

function timeLabel(time) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return ''
  try {
    return new Date(time).toLocaleTimeString([], {
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
  } catch (_error) {
    return ''
  }
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function firstLine(value) {
  const lines = String(value || '').split('\n')
  const index = lines.findIndex(line => line.trim())
  return index < 0 ? '' : lines[index].trim()
}

function restText(value) {
  const lines = String(value || '').split('\n')
  const index = lines.findIndex(line => line.trim())
  return index < 0 ? '' : lines.slice(index + 1).join('\n').trim()
}

function titleFrom(text, role) {
  return clip(firstLine(text) || role, 44)
}

function describeResult(kind, role, title, body) {
  return { kind, role, title, body }
}

function isForkableSeq(seq) {
  return Number.isSafeInteger(seq) && seq >= 0
}

function describe(node, t) {
  const kind = node && node.kind ? String(node.kind) : ''
  if (kind === 'unknown') {
    const role = t('node.unknown')
    return describeResult(
      kind, role, clip(node.type || role, 44),
      clip(JSON.stringify(node.data === undefined ? '' : node.data), 90),
    )
  }
  const data = node && node.data && typeof node.data === 'object' ? node.data : node
  switch (kind) {
    case 'user': {
      const role = t('node.question')
      const text = textOf(data.content)
      return describeResult(kind, role, titleFrom(text, role), restText(text))
    }
    case 'steering': {
      const role = t('node.steering')
      const text = textOf(data.content)
      return describeResult(kind, role, titleFrom(text, role), restText(text))
    }
    case 'assistant': {
      const role = t('node.answer')
      const text = textOf(data.blocks)
      return describeResult(kind, role, titleFrom(text, role), restText(text))
    }
    case 'tool-result': {
      const role = t('node.tool')
      const name = firstString(data.name, data.call && data.call.name)
      const body = firstString(
        textOf(data.content), data.call && data.call.argsRaw,
        data.error && data.error.reason,
      )
      const title = clip(
        (name || role) + (data.isError ? ' \u00b7 ' + t('node.error') : ''), 44,
      )
      return describeResult(kind, role, title, body)
    }
    case 'command': {
      const role = t('node.command')
      const command = data.command || data
      return describeResult(
        kind, role, clip(command.name || role, 44), clip(command.args || '', 90),
      )
    }
    case 'context': {
      const role = t('node.context')
      const text = textOf(data.content)
      return describeResult(kind, role, titleFrom(text, role), restText(text))
    }
    case 'turn-error': {
      const role = t('node.error')
      return describeResult(kind, role, clip(firstString(data.message, data.code, role), 44), '')
    }
    case 'turn-max-tokens': {
      const role = t('node.error')
      return describeResult(kind, role, t('node.maxTokens'), '')
    }
    case 'model-retry': {
      const role = t('node.retry')
      const reason = firstString(
        data.failure && data.failure.message, data.message, data.reason, data.retryState,
      )
      return describeResult(kind, role, clip(reason || role, 44), '')
    }
    case 'compaction': {
      const role = t('node.compaction')
      return describeResult(kind, role, clip(data.summary || role, 44), '')
    }
    default: {
      const role = t('node.fallback')
      return describeResult(kind, role, clip(kind || role, 44), '')
    }
  }
}

function buildFlows(nodes, partial, runningCalls, t) {
  const flows = []
  let current = null
  nodes.forEach((node, index) => {
    if (!node || typeof node !== 'object') return
    const kind = String(node.kind || '')
    const usableSeq = isForkableSeq(node.seq)
    const turn = typeof node.turn === 'number'
      ? node.turn
      : (node.data && typeof node.data.turn === 'number' ? node.data.turn : undefined)
    if (kind === 'user') {
      current = {
        key: 'flow-' + (usableSeq ? node.seq : index),
        seq: usableSeq ? node.seq : undefined,
        question: describe(node, t),
        questionTime: timeLabel(node.time),
        turn: undefined,
        items: [],
      }
      flows.push(current)
      return
    }
    if (kind === 'assistant' || kind === 'tool-result' || kind === 'command'
      || kind === 'context' || kind === 'turn-error' || kind === 'turn-max-tokens'
      || kind === 'model-retry' || kind === 'compaction' || kind === 'unknown'
      || kind === 'steering') {
      if (current === null) {
        current = {
          key: 'flow-head-' + (usableSeq ? node.seq : index),
          seq: usableSeq ? node.seq : undefined,
          question: describeResult('context', t('node.context'), t('node.context'), ''),
          questionTime: timeLabel(node.time),
          turn: undefined,
          items: [],
        }
        flows.push(current)
      }
      if (kind === 'assistant' && typeof turn === 'number' && current.turn === undefined) {
        current.turn = turn
      }
      current.items.push(Object.assign({ seq: usableSeq ? node.seq : undefined }, describe(node, t)))
    }
  })
  if (partial || runningCalls.length > 0) {
    if (flows.length === 0) {
      flows.push({
        key: 'flow-live',
        seq: undefined,
        question: { title: t('node.context'), body: '' },
        questionTime: '',
        turn: undefined,
        items: [],
      })
    }
    const flowFor = (turn) => {
      if (typeof turn !== 'number') return undefined
      return flows.find(flow => flow.turn === turn)
    }
    if (partial) {
      const role = t('node.answer')
      const text = textOf(partial.blocks)
      const target = flowFor(partial.turn) || flows[flows.length - 1]
      target.items.push(describeResult(
        'assistant', role, titleFrom(text, t('node.generating')), restText(text),
      ))
    }
    runningCalls.forEach((call) => {
      const role = t('node.toolRunning')
      const target = flowFor(call.turn) || flows[flows.length - 1]
      target.items.push(describeResult(
        'tool-result', role, clip(call.name || role, 44), clip(call.argsRaw || '', 90),
      ))
    })
  }
  return flows
}

function summarize(flow, t) {
  const answers = flow.items.filter(item => item.kind === 'assistant')
  const tools = flow.items.filter(item => item.kind === 'tool-result' || item.kind === 'tool-call')
  const errors = flow.items.filter(item => item.kind === 'turn-error'
    || item.kind === 'turn-max-tokens' || item.kind === 'model-retry')
  const lead = answers[0] || flow.items[0]
  const body = (answers[0] && answers[0].body) || (flow.items[0] && flow.items[0].body) || ''
  const counts = []
  if (answers.length) counts.push(t('count.answer') + ': ' + answers.length)
  if (tools.length) counts.push(t('count.tool') + ': ' + tools.length)
  if (errors.length) counts.push(t('count.error') + ': ' + errors.length)
  const seqs = flow.items.map(item => item.seq).filter(isForkableSeq)
  return {
    role: lead ? lead.role : t('node.answer'),
    title: lead ? lead.title : t('noWork'),
    body: clip(body, 110),
    meta: counts.join(' \u00b7 '),
    endSeq: seqs.length ? Math.max(...seqs) : undefined,
  }
}

function ForkButton({ onFork, seq, kind, label, t }) {
  const [busy, setBusy] = useState(false)
  if (!isForkableSeq(seq) || typeof onFork !== 'function') return null
  return h('button', {
    type: 'button',
    className: 'cm-fork nodrag',
    disabled: busy,
    onClick: async () => {
      setBusy(true)
      try {
        await onFork(seq, kind)
      } catch (_error) {
        // A failed fork leaves the source session unchanged.
      } finally {
        setBusy(false)
      }
    },
  }, busy ? t('forking') : label)
}

function QuestionNode({ data }) {
  return h('div', { className: 'cm-node cm-question' },
    h(Handle, { type: 'target', position: Position.Top, id: 'up', className: 'cm-handle' }),
    h(Handle, { type: 'source', position: Position.Bottom, id: 'down', className: 'cm-handle' }),
    h(Handle, { type: 'source', position: Position.Right, id: 'right', className: 'cm-handle' }),
    h(Handle, { type: 'source', position: Position.Left, id: 'left', className: 'cm-handle' }),
    h('div', { className: 'cm-node-head' },
      h('span', { className: 'cm-node-role' }, data.role || ''),
      data.time ? h('span', { className: 'cm-node-time' }, data.time) : null,
    ),
    h('div', { className: 'cm-node-title' }, data.title),
    data.body ? h('div', { className: 'cm-node-body' }, data.body) : null,
    h(ForkButton, {
      onFork: data.onFork, seq: data.forkSeq, kind: 'question',
      label: data.forkLabel, t: data.t,
    }),
  )
}

function AnswerNode({ data }) {
  const [expanded, setExpanded] = useState(false)
  return h('div', { className: 'cm-node cm-answer' },
    h(Handle, { type: 'target', position: Position.Left, id: 'left', className: 'cm-handle' }),
    h(Handle, { type: 'target', position: Position.Right, id: 'right', className: 'cm-handle' }),
    h(Handle, { type: 'source', position: Position.Right, id: 'branch', className: 'cm-handle' }),
    h('div', { className: 'cm-node-head' },
      h('span', { className: 'cm-node-role' }, data.role || ''),
      data.time ? h('span', { className: 'cm-node-time' }, data.time) : null,
    ),
    h('div', { className: 'cm-node-title' }, data.title),
    data.body ? h('div', { className: 'cm-node-body' }, data.body) : null,
    data.meta ? h('div', { className: 'cm-node-meta' }, data.meta) : null,
    data.items.length > 0 ? h('button', {
      type: 'button',
      className: 'cm-toggle nodrag',
      'aria-expanded': expanded,
      onClick: () => setExpanded(value => !value),
    }, expanded ? data.collapseLabel : data.expandLabel) : null,
    expanded ? h('div', { className: 'cm-items nowheel nodrag' },
      data.items.map((item, index) => h('div', { key: index, className: 'cm-item' },
        h('span', { className: 'cm-item-title' },
          item.role ? item.role + ' \u00b7 ' + item.title : item.title,
        ),
        item.body ? h('span', { className: 'cm-item-body' }, item.body) : null,
      )),
    ) : null,
    h(ForkButton, {
      onFork: data.onFork, seq: data.forkSeq, kind: 'answer',
      label: data.forkLabel, t: data.t,
    }),
  )
}

function BranchHeaderNode({ data }) {
  return h('div', { className: 'cm-node cm-branch' },
    h(Handle, { type: 'target', position: Position.Left, id: 'left', className: 'cm-handle' }),
    h('div', { className: 'cm-node-head' },
      h('span', { className: 'cm-node-role' }, data.role || ''),
      data.time ? h('span', { className: 'cm-node-time' }, data.time) : null,
    ),
    h('div', { className: 'cm-node-title' }, data.title),
    h('div', { className: 'cm-node-meta' }, data.meta),
    h('div', { className: 'cm-branch-actions' },
      h('button', {
        type: 'button', className: 'cm-fork nodrag',
        onClick: data.onOpen,
      }, data.openLabel),
      h('button', {
        type: 'button', className: 'cm-toggle nodrag',
        onClick: data.onHide,
      }, data.hideLabel),
    ),
  )
}

function createBranchStore(ctx, sessionId, t) {
  const key = 'dsh-status-map:branches:' + sessionId
  let value = []
  let rebuilding = false
  const listeners = new Set()
  const childSubs = new Map()
  const emit = () => { for (const listener of listeners) listener() }
  const read = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch (_error) {
      return []
    }
  }
  const write = (entries) => {
    try {
      localStorage.setItem(key, JSON.stringify(entries))
    } catch (_error) {
      // Storage may be unavailable; branches then last only for this mount.
    }
  }
  const ensureChildSub = (childId) => {
    if (childSubs.has(childId)) return
    try {
      const target = ctx.uiConversation.binding(childId).target('chat')
      const unsubscribe = target.subscribe(() => { if (!rebuilding) rebuild() })
      childSubs.set(childId, unsubscribe)
    } catch (_error) {
      childSubs.set(childId, () => {})
    }
  }
  const rebuild = () => {
    if (rebuilding) return
    rebuilding = true
    try {
      const entries = read().filter(entry => entry && typeof entry.childId === 'string')
      const ids = new Set(entries.map(entry => entry.childId))
      for (const [childId, unsubscribe] of childSubs) {
        if (!ids.has(childId)) {
          unsubscribe()
          childSubs.delete(childId)
        }
      }
      value = entries.map((entry) => {
        ensureChildSub(entry.childId)
        let flows = []
        try {
          const target = ctx.uiConversation.binding(entry.childId).target('chat')
          const snapshot = target.getSnapshot()
          if (snapshot) {
            flows = buildFlows(
              snapshot.legacy.nodes, snapshot.legacy.partial,
              snapshot.legacy.runningCalls, t,
            )
          }
        } catch (_error) {
          flows = []
        }
        return Object.assign({}, entry, { flows })
      })
    } finally {
      rebuilding = false
    }
    emit()
  }
  rebuild()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    add(childId, forkedAtSeq, forkKind) {
      const entries = read().filter(entry => entry.childId !== childId)
      entries.push({
        childId,
        forkedAtSeq,
        forkKind,
        createdAt: Date.now(),
      })
      write(entries)
      rebuild()
      window.dispatchEvent(new Event('dsh-status-map:branches'))
    },
    remove(childId) {
      write(read().filter(entry => entry.childId !== childId))
      rebuild()
      window.dispatchEvent(new Event('dsh-status-map:branches'))
    },
  }
}

function ThemePanel({ theme, onChange, t }) {
  const modes = [
    ['system', t('theme.system')],
    ['light', t('theme.light')],
    ['dark', t('theme.dark')],
    ['custom', t('theme.custom')],
  ]
  const colors = [
    ['accent', t('theme.accent')],
    ['bg', t('theme.background')],
    ['surface', t('theme.surface')],
    ['surface2', t('theme.surface2')],
    ['text', t('theme.text')],
    ['text2', t('theme.text2')],
  ]
  const setMode = (mode) => onChange({ mode, custom: theme.custom })
  const setColor = (key, value) => onChange({
    mode: 'custom',
    custom: Object.assign({}, theme.custom, { [key]: value }),
  })
  return h('div', {
    className: 'cm-theme-panel nowheel nodrag',
    id: 'cm-theme-panel',
    role: 'dialog',
    'aria-label': t('theme.button'),
  },
    h('div', { className: 'cm-theme-modes' },
      modes.map(([mode, label]) => h('button', {
        key: mode,
        type: 'button',
        className: 'cm-theme-mode' + (theme.mode === mode ? ' is-active' : ''),
        'aria-pressed': theme.mode === mode,
        onClick: () => setMode(mode),
      }, label)),
    ),
    theme.mode === 'custom' ? h('div', { className: 'cm-theme-colors' },
      colors.map(([key, label]) => h('label', { key, className: 'cm-theme-color' },
        h('span', null, label),
        h('input', {
          type: 'color',
          value: theme.custom[key] || DEFAULT_CUSTOM[key],
          onChange: event => setColor(key, event.target.value),
        }),
      )),
    ) : h('div', { className: 'cm-theme-note' }, t('theme.hint')),
  )
}

const themeCss = `
.cm-root {
  --cm-bg: var(--dsw-alias-bg-base);
  --cm-surface: var(--dsw-alias-bg-layer-1);
  --cm-surface2: var(--dsw-alias-bg-layer-2);
  --cm-border: var(--dsw-alias-border-l1);
  --cm-border2: var(--dsw-alias-border-l2);
  --cm-border-soft: var(--cm-border);
  --cm-text: var(--dsw-alias-label-primary);
  --cm-text2: var(--dsw-alias-label-secondary);
  --cm-accent: var(--dsw-alias-brand-primary);
  --xy-background-color: transparent; --xy-edge-stroke: var(--cm-text2);
  --xy-edge-stroke-selected: var(--cm-accent); --xy-edge-stroke-width: 2;
  --xy-node-color: var(--cm-text); --xy-handle-background-color: var(--cm-accent);
  --xy-handle-border-color: var(--cm-surface);
  --xy-controls-button-background-color: var(--cm-surface);
  --xy-controls-button-color: var(--cm-text);
  --xy-controls-button-border-color: var(--cm-border);
  --xy-controls-box-shadow: none;
  --xy-minimap-background-color: var(--cm-surface);
  --xy-minimap-mask-background-color: var(--cm-bg);
  --xy-minimap-node-background-color: var(--cm-accent);
  --xy-background-pattern-dots-color-default: var(--cm-border);
  --xy-background-pattern-color: var(--cm-border);
  --xy-attribution-background-color: transparent; }
@supports (color: color-mix(in srgb, red, blue)) {
  .cm-root { --cm-border-soft: color-mix(in srgb, var(--cm-border) 40%, transparent); }
}
.cm-root { box-sizing:border-box; height:100%; display:flex; flex-direction:column;
  width:calc(100% + var(--dsh-scrollbar-width, 5px) + 2px);
  margin-right:calc(-1 * (var(--dsh-scrollbar-width, 5px) + 2px));
  font-family:inherit; color:var(--cm-text); }
.cm-canvas-tools { position:absolute; top:10px; right:10px; z-index:15;
  display:flex; flex-direction:column; align-items:flex-end; gap:6px; }
.cm-canvas-tool { box-sizing:border-box; width:28px; height:28px; padding:0; display:flex;
  align-items:center; justify-content:center; border-radius:4px; cursor:pointer;
  border:1px solid var(--cm-border); background:var(--cm-surface); color:var(--cm-text); }
.cm-theme-panel { position:absolute; right:0; top:34px; z-index:20; width:260px; padding:12px;
  border:1px solid var(--cm-border); border-radius:10px; background:var(--cm-surface);
  box-shadow:0 8px 24px rgba(0,0,0,0.18); }
.cm-theme-modes { display:grid; grid-template-columns:repeat(2,1fr); gap:6px; }
.cm-theme-mode { padding:5px 4px; font-size:11px; cursor:pointer; border-radius:5px;
  border:1px solid var(--cm-border); background:transparent; color:var(--cm-text2); }
.cm-theme-mode.is-active { border-color:var(--cm-accent); color:var(--cm-accent); background:var(--cm-surface2); }
.cm-theme-colors { display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-top:10px; }
.cm-theme-color { display:flex; align-items:center; justify-content:space-between; gap:5px;
  font-size:11px; color:var(--cm-text2); }
.cm-theme-color input { width:30px; height:22px; padding:0; border:1px solid var(--cm-border);
  background:transparent; cursor:pointer; }
.cm-theme-note { margin-top:9px; font-size:11px; color:var(--cm-text2); line-height:16px; }
.cm-canvas { position:relative; flex:1 1 auto; min-height:0; width:100%; border:0.5px solid var(--cm-border-soft);
  border-radius:0; overflow:hidden; background:var(--cm-bg); }
.cm-empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
  font-size:13px; color:var(--cm-text2); pointer-events:none; }
.cm-node { box-sizing:border-box; width:320px; padding:12px 14px; border-radius:10px;
  background:var(--cm-surface); border:1px solid var(--cm-border);
  color:var(--cm-text); font-family:inherit; }
.cm-question { border-left:3px solid var(--cm-accent); }
.cm-answer { border-left:3px solid var(--cm-text2); }
.cm-branch { border-left:3px dashed var(--cm-accent); background:var(--cm-surface2); }
.cm-node-head { display:flex; justify-content:space-between; gap:8px; align-items:baseline; }
.cm-node-role { font-size:10px; font-weight:700; letter-spacing:0.06em; color:var(--cm-accent); }
.cm-node-title { margin-top:4px; font-size:12px; font-weight:650; line-height:17px;
  color:var(--cm-text); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;
  overflow:hidden; overflow-wrap:anywhere; }
.cm-node-time { flex:0 0 auto; font-size:11px; color:var(--cm-text2); font-variant-numeric:tabular-nums; }
.cm-node-body { margin-top:5px; font-size:12px; line-height:18px; color:var(--cm-text2);
  overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
.cm-node-meta { margin-top:8px; font-size:11px; color:var(--cm-text2); }
.cm-toggle { margin-top:8px; padding:3px 8px; font-size:11px; cursor:pointer; border-radius:5px;
  border:1px solid var(--cm-border); background:transparent; color:var(--cm-text2); }
.cm-fork { margin-top:8px; margin-right:6px; padding:3px 8px; font-size:11px; cursor:pointer; border-radius:5px;
  border:1px solid var(--cm-accent); background:transparent; color:var(--cm-accent); }
.cm-fork:disabled { opacity:0.6; cursor:default; }
.cm-branch-actions { display:flex; gap:6px; margin-top:8px; }
.cm-branch-actions .cm-fork, .cm-branch-actions .cm-toggle { margin-top:0; }
.cm-items { margin-top:8px; max-height:180px; overflow:auto; display:flex; flex-direction:column; gap:6px; }
.cm-item { padding:5px 7px; border-left:2px solid var(--cm-border2); background:var(--cm-surface2); }
.cm-item-title { display:block; font-size:11px; font-weight:600; color:var(--cm-text); }
.cm-item-body { display:block; margin-top:2px; font-size:11px; line-height:15px; color:var(--cm-text2); overflow-wrap:anywhere; }
.cm-handle { width:7px; height:7px; }
`

function StateFlowView({ useChat, t, openView, fork, branchStore, openSession }) {
  const { fitView } = useReactFlow()
  const [theme, setTheme] = useState(readTheme)
  const [themeOpen, setThemeOpen] = useState(false)
  const changeTheme = (next) => {
    setTheme(next)
    try {
      localStorage.setItem(THEME_KEY, JSON.stringify(next))
    } catch (_error) {
      // The theme still applies for this mount.
    }
  }
  useEffect(() => {
    if (!themeOpen) return undefined
    const close = (event) => {
      if (!event.target.closest || !event.target.closest('.cm-canvas-tool, .cm-theme-panel')) {
        setThemeOpen(false)
      }
    }
    const escape = (event) => {
      if (event.key === 'Escape') setThemeOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', escape)
    }
  }, [themeOpen])
  useEffect(() => {
    const sync = (event) => {
      if (event.key === THEME_KEY) setTheme(readTheme())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const nodes = useChat(s => s.legacy.nodes) || []
  const partial = useChat(s => s.legacy.partial)
  const runningCalls = useChat(s => s.legacy.runningCalls) || []
  const flows = useMemo(
    () => buildFlows(nodes, partial, runningCalls, t),
    [nodes, partial, runningCalls, t],
  )
  const branches = useSyncExternalStore(branchStore.subscribe, branchStore.getSnapshot)
  const nodeTypes = useMemo(() => ({
    question: QuestionNode, answer: AnswerNode, branch: BranchHeaderNode,
  }), [])
  const computedNodes = useMemo(() => {
    const cols = Math.max(1, Math.min(4, Math.round(Math.sqrt(flows.length * 0.83))))
    const rows = Math.ceil(flows.length / cols)
    const colWidth = 860
    const rowHeight = 360
    const result = flows.flatMap((flow, index) => {
      const answer = summarize(flow, t)
      const col = Math.floor(index / rows)
      const row = index % rows
      const baseX = col * colWidth
      const y = row * rowHeight
      return [
        {
          id: 'q-' + flow.key,
          type: 'question',
          position: { x: baseX + 40, y },
          data: {
            title: flow.question.title, body: flow.question.body,
            role: flow.question.role,
            time: flow.questionTime,
            forkSeq: flow.seq, forkLabel: t('fork.question'),
            onFork: fork, t,
          },
        },
        {
          id: 'a-' + flow.key,
          type: 'answer',
          position: { x: baseX + 440, y },
          data: {
            title: answer.title, body: answer.body, meta: answer.meta,
            role: answer.role,
            time: '',
            items: flow.items,
            forkSeq: answer.endSeq, forkLabel: t('fork.answer'),
            onFork: fork, t,
            expandLabel: t('expand') + ' (' + flow.items.length + ')',
            collapseLabel: t('collapse'),
          },
        },
      ]
    })
    branches.forEach((branch, branchIndex) => {
      const x = cols * colWidth + 200 + branchIndex * 760
      result.push({
        id: 'bh-' + branch.childId,
        type: 'branch',
        position: { x, y: 0 },
        data: {
          title: t('branch.title') + ' ' + String(branchIndex + 1),
          role: t('branch.title'),
          meta: t('branch.meta').replace('{seq}', String(branch.forkedAtSeq)),
          time: timeLabel(branch.createdAt),
          openLabel: t('branch.open'),
          hideLabel: t('branch.hide'),
          onOpen: () => openSession(branch.childId),
          onHide: () => branchStore.remove(branch.childId),
          t,
        },
      })
      branch.flows.forEach((flow, index) => {
        const answer = summarize(flow, t)
        const prefix = 'b-' + branch.childId + '-'
        const qx = x
        const ax = x + 400
        result.push({
          id: prefix + 'q-' + flow.key,
          type: 'question',
          position: { x: qx, y: 120 + index * 360 },
          data: {
            title: flow.question.title, body: flow.question.body,
            role: flow.question.role,
            time: flow.questionTime, t,
          },
        })
        result.push({
          id: prefix + 'a-' + flow.key,
          type: 'answer',
          position: { x: ax, y: 120 + index * 360 },
          data: {
            title: answer.title, body: answer.body, meta: answer.meta,
            role: answer.role,
            time: '', items: flow.items, t,
            expandLabel: t('expand') + ' (' + flow.items.length + ')',
            collapseLabel: t('collapse'),
          },
        })
      })
    })
    return result
  }, [flows, branches, t, fork, branchStore, openSession])
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState([])
  useEffect(() => {
    setRfNodes((current) => {
      const previous = new Map(current.map(node => [node.id, node]))
      return computedNodes.map((node) => {
        const old = previous.get(node.id)
        return old ? { ...node, position: old.position, selected: old.selected } : node
      })
    })
  }, [computedNodes, setRfNodes])
  const previousCount = useRef(flows.length)
  useEffect(() => {
    if (flows.length > previousCount.current) {
      previousCount.current = flows.length
      const frame = requestAnimationFrame(() => fitView({ padding: 0.18, duration: 300 }))
      return () => cancelAnimationFrame(frame)
    }
    previousCount.current = flows.length
    return undefined
  }, [flows.length, fitView])
  useEffect(() => {
    const refresh = () => branchStore.getSnapshot()
    window.addEventListener('dsh-status-map:branches', refresh)
    return () => window.removeEventListener('dsh-status-map:branches', refresh)
  }, [branchStore])
  const rfEdges = useMemo(() => {
    const edge = (id, source, sourceHandle, target, targetHandle, dashed) => ({
      id, source, sourceHandle, target, targetHandle,
      type: 'smoothstep',
      markerEnd: { type: MarkerType.ArrowClosed },
      ...(dashed ? { style: { stroke: 'var(--dsw-alias-brand-primary)', strokeDasharray: '6 4' } } : {}),
    })
    const result = []
    flows.forEach((flow, index) => {
      const next = flows[index + 1]
      const reversed = index % 2 === 1
      result.push(edge(
        'qa-' + flow.key, 'q-' + flow.key, reversed ? 'left' : 'right',
        'a-' + flow.key, reversed ? 'right' : 'left',
      ))
      if (next) {
        result.push(edge('qq-' + flow.key, 'q-' + flow.key, 'down', 'q-' + next.key, 'up'))
      }
    })
    branches.forEach((branch, branchIndex) => {
      const parent = flows.find(flow => flow.seq === branch.forkedAtSeq
        || flow.items.some(item => item.seq === branch.forkedAtSeq))
      if (parent) {
        const sourceId = branch.forkKind === 'question' ? 'q-' + parent.key : 'a-' + parent.key
        const sourceHandle = branch.forkKind === 'question' ? 'right' : 'branch'
        result.push(edge(
          'link-' + branch.childId, sourceId, sourceHandle,
          'bh-' + branch.childId, 'left', true,
        ))
      }
      branch.flows.forEach((flow, index) => {
        const prefix = 'b-' + branch.childId + '-'
        const next = branch.flows[index + 1]
        const reversed = index % 2 === 1
        result.push(edge(
          prefix + 'qa-' + flow.key, prefix + 'q-' + flow.key,
          reversed ? 'left' : 'right',
          prefix + 'a-' + flow.key, reversed ? 'right' : 'left',
        ))
        if (next) {
          result.push(edge(
            prefix + 'qq-' + flow.key, prefix + 'q-' + flow.key, 'down',
            prefix + 'q-' + next.key, 'up',
          ))
        }
      })
    })
    return result
  }, [flows, branches])

  return h('div', { className: 'cm-root', style: themeVariables(theme) },
    h('style', null, flowCss + themeCss),
    h('div', { className: 'cm-canvas' },
      flows.length === 0 && branches.length === 0
        ? h('div', { className: 'cm-empty' }, t('empty'))
        : null,
      h('div', { className: 'cm-canvas-tools' },
        h('button', {
          type: 'button',
          className: 'cm-canvas-tool nodrag',
          title: t('theme.button'),
          'aria-label': t('theme.button'),
          'aria-expanded': themeOpen,
          'aria-controls': 'cm-theme-panel',
          onClick: () => setThemeOpen(value => !value),
        },
          h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true },
            h('circle', { cx: 6, cy: 6, r: 4, fill: 'var(--cm-accent)' }),
            h('circle', { cx: 10, cy: 10, r: 4, fill: 'var(--cm-text2)', opacity: 0.75 }),
          ),
        ),
        themeOpen ? h(ThemePanel, { theme, onChange: changeTheme, t }) : null,
      ),
      h(ReactFlow, {
        nodes: rfNodes,
        edges: rfEdges,
        onNodesChange,
        nodeTypes,
        fitView: true,
        fitViewOptions: { padding: 0.18 },
        minZoom: 0.1,
        maxZoom: 2,
        nodesDraggable: true,
        edgesFocusable: false,
        proOptions: { hideAttribution: true },
      },
        h(Background, { variant: 'dots', gap: 18, size: 1.5 }),
        h(Controls, { showInteractive: false }),
        h(MiniMap, { pannable: true, zoomable: true }),
      ),
    ),
  )
}

function StateFlowViewOuter(props) {
  return h(ReactFlowProvider, null, h(StateFlowView, props))
}

export function install() {
  const dictionaries = {
    en: {
      'meta.title': 'Status map',
      'meta.description': 'Adds a Conversation tab with one node per Q&A, a zoom/pan canvas, side-by-side fork branches, and a per-view theme picker.',
      'view.statusMap': 'Status map',
      'theme.button': 'Theme',
      'theme.system': 'Follow system',
      'theme.light': 'Light',
      'theme.dark': 'Dark',
      'theme.custom': 'Custom',
      'theme.hint': 'Follow system uses the app theme. Choose Custom to edit colors.',
      'theme.accent': 'Accent',
      'theme.background': 'Background',
      'theme.surface': 'Cards',
      'theme.surface2': 'Nested',
      'theme.text': 'Text',
      'theme.text2': 'Muted text',
      'node.question': 'My request',
      'node.steering': 'Follow-up during turn',
      'node.answer': 'Implementation',
      'node.tool': 'Tool',
      'node.command': 'Command',
      'node.context': 'Context',
      'node.error': 'Error',
      'node.maxTokens': 'Output limit reached',
      'node.retry': 'Retry',
      'node.compaction': 'Context compaction',
      'node.unknown': 'Event',
      'node.generating': 'Generating\u2026',
      'node.toolRunning': 'Running tool',
      'node.fallback': 'Activity',
      'count.answer': 'answers',
      'count.tool': 'tools',
      'count.error': 'errors',
      'expand': 'Show steps',
      'collapse': 'Hide steps',
      'fork.question': 'Continue from here',
      'fork.answer': 'Continue after this answer',
      'forking': 'Branching\u2026',
      'branch.title': 'Branch',
      'branch.meta': 'forked at seq {seq}',
      'branch.open': 'Open',
      'branch.hide': 'Hide',
      'noWork': 'No answer recorded yet',
      'empty': 'No conversation content yet',
    },
    zh: {
      'meta.title': '状态地图',
      'meta.description': '新增一个对话视图：一次问答一个节点，可缩放平移，分叉分支并列显示，并提供独立的主题切换。',
      'view.statusMap': '状态地图',
      'theme.button': '主题',
      'theme.system': '跟随系统',
      'theme.light': '浅色',
      'theme.dark': '深色',
      'theme.custom': '自定义',
      'theme.hint': '跟随系统使用软件主题；选择自定义可编辑颜色。',
      'theme.accent': '强调色',
      'theme.background': '背景',
      'theme.surface': '卡片',
      'theme.surface2': '嵌套层',
      'theme.text': '文字',
      'theme.text2': '次要文字',
      'node.question': '我的需求',
      'node.steering': '轮次中的追问',
      'node.answer': '实施',
      'node.tool': '工具',
      'node.command': '命令',
      'node.context': '上下文',
      'node.error': '错误',
      'node.maxTokens': '输出已达上限',
      'node.retry': '重试',
      'node.compaction': '上下文压缩',
      'node.unknown': '事件',
      'node.generating': '正在生成\u2026',
      'node.toolRunning': '工具执行中',
      'node.fallback': '活动',
      'count.answer': '回答',
      'count.tool': '工具',
      'count.error': '错误',
      'expand': '展开步骤',
      'collapse': '收起步骤',
      'fork.question': '从此处继续',
      'fork.answer': '从此回答后继续',
      'forking': '正在创建分支\u2026',
      'branch.title': '分支',
      'branch.meta': '分叉于 seq {seq}',
      'branch.open': '打开',
      'branch.hide': '隐藏',
      'noWork': '尚无对应回答',
      'empty': '当前会话还没有内容',
    },
  }
  return {
    inject: ['slots', 'locale', 'sessions', 'uiWorkspace', 'uiConversation'],
    apply(ctx) {
      ctx.effect(() => {
        const disposers = [
          ctx.locale.register(NS, 'en', dictionaries.en),
          ctx.locale.register(NS, 'zh', dictionaries.zh),
        ]
        return () => disposers.forEach(dispose => dispose())
      }, 'dsh-status-map: locale')
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: 'status-map',
        order: 20,
        locale: NS,
        inject: (sessionId) => {
          const branchStore = createBranchStore(ctx, sessionId, t)
          return {
            branchStore,
            openSession: (childId) => ctx.uiWorkspace.openSession(childId),
            fork: async (seq, kind) => {
              if (!isForkableSeq(seq)) return
              const childId = await ctx.sessions.fork({
                sessionId,
                atSeq: seq,
                increaseTitle: true,
              })
              branchStore.add(childId, seq, kind)
              ctx.uiWorkspace.openSession(childId)
            },
          }
        },
      }, StateFlowViewOuter))
    },
  }
}
