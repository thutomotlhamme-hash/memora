'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { QrImage } from '@/components/Share';
import { useToast } from '@/components/Toast';
import { useNow } from '@/lib/hooks';
import { PROGRAMME_PARTS, PROGRAMME_TYPE_LABELS, partLabel, partOf, partStart, partStartLabel, sortByPart, fmtDate, journeyOrderProblem, localDateKey, newId, programmeTypeLabel, stopLabel, type ProgrammeItem, type ProgrammePart, type ProgrammeType, type Stop } from '@/lib/memorial';
import type { ProcessionRecord } from '@/lib/procession';
import { ProcessionControl, type ProcessionHandle } from './ProcessionControl';
import { partsForStop } from '@/lib/stage';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { QuickPicks } from '@/components/editor/QuickPicks';
import { AUTO_RUN, FUNERAL_ENDED, autoFrom, dayOfPart, endedDay, endedKey, isAutoKey, liveProgrammeState, type RunDay } from '@/lib/live';
import { afterPicks, durations, fromMinutes, insertItem, moveItem, shiftFrom, shiftTodaysStops, startItem, toMinutes } from '@/lib/runsheet';

// The funeral-day coordinator's console. Every change is shown at once, saved in
// the background, and reaches guests' memorial pages within half a minute.
// Two coordinators on two phones never overwrite each other: a save based on an
// old version is refused, and the console switches to the latest one.

export type RunSnapshot = {
  name: string;
  slug: string;
  status: string;
  journey: Stop[];
  programme: ProgrammeItem[];
  liveKey: string | null;
  updatedAt: string;
  procession?: ProcessionRecord | null;
  /** Items that actually ran. */
  done?: string[];
};

type Pending = { programme?: ProgrammeItem[]; stopTimes?: Map<string, { id: string; time: string; departTime: string }>; liveKey?: string | null; done?: string[] };
type SaveState = 'saved' | 'saving' | 'offline' | 'error';

const POLL_MS = 15_000;
const blank = (part: ProgrammePart = 'service'): ProgrammeItem => ({ id: newId('item'), part, type: 'custom', time: '', title: '', presenter: '', detail: '' });

export function RunSheet({ token, initial }: { token: string; initial: RunSnapshot }) {
  const toast = useToast();
  const now = useNow();
  const [snap, setSnap] = useState<RunSnapshot>(initial);
  const [save, setSave] = useState<SaveState>('saved');
  const [revoked, setRevoked] = useState(false);
  const [moveStops, setMoveStops] = useState(true);
  const [shiftOnStart, setShiftOnStart] = useState(true);
  const [chosenDay, setChosenDay] = useState<RunDay | null>(null);
  const [editing, setEditing] = useState<{ item: ProgrammeItem; afterIndex: number | null } | null>(null);
  /** This run-sheet's own link, shown as a QR code to open it on another phone. */
  const [handover, setHandover] = useState<string | null>(null);

  // ---- Saving ---------------------------------------------------------------
  const base = useRef(initial.updatedAt);
  const pending = useRef<Pending | null>(null);
  const busy = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const api = `/api/run/${encodeURIComponent(token)}`;

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (pending.current) {
        const p = pending.current;
        pending.current = null;
        setSave('saving');
        let res: Response;
        try {
          res = await fetch(api, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              base: base.current,
              ...(p.programme ? { programme: p.programme } : {}),
              ...(p.stopTimes ? { stopTimes: [...p.stopTimes.values()] } : {}),
              ...(p.liveKey !== undefined ? { liveKey: p.liveKey } : {}),
              ...(p.done !== undefined ? { done: p.done } : {}),
            }),
          });
        } catch {
          // No signal. Keep the change and try again shortly (newer edits win).
          pending.current = merge(p, pending.current);
          setSave('offline');
          if (retryTimer.current) clearTimeout(retryTimer.current);
          retryTimer.current = setTimeout(() => void flush(), 5000);
          return;
        }
        const body = await res.json().catch(() => ({}));
        if (res.status === 409 && body?.snapshot) {
          pending.current = null;
          base.current = body.snapshot.updatedAt;
          setSnap(body.snapshot);
          setSave('saved');
          toast('Someone else changed the programme a moment ago. You’re now on the latest version; please redo your last change.', 'error');
          return;
        }
        if (res.status === 404) {
          setRevoked(true);
          return;
        }
        if (!res.ok) {
          setSave('error');
          toast(body?.error || 'That change could not be saved.', 'error');
          return;
        }
        base.current = body.updatedAt;
        // Only adopt the server's copy when nothing newer is waiting to be sent.
        if (!pending.current) setSnap(body);
      }
      setSave('saved');
    } finally {
      busy.current = false;
    }
  }, [api, toast]);

  /** Apply a change on screen immediately and queue it for saving. */
  const commit = useCallback(
    (next: Partial<Pick<RunSnapshot, 'programme' | 'journey' | 'liveKey' | 'done'>>, change: Pending) => {
      setSnap((s) => ({ ...s, ...next }));
      pending.current = merge(pending.current, change);
      void flush();
    },
    [flush],
  );

  // ---- Keeping up with other phones and the family's editor ----------------
  const editingRef = useRef(false);
  useEffect(() => {
    editingRef.current = Boolean(editing);
  }, [editing]);

  useEffect(() => {
    const poll = async () => {
      if (document.hidden || busy.current || pending.current || editingRef.current) return;
      try {
        const res = await fetch(api, { cache: 'no-store' });
        if (res.status === 404) return setRevoked(true);
        if (!res.ok) return;
        const body = (await res.json()) as RunSnapshot;
        // Another phone may have started or ended the procession without changing the programme.
        if (body.updatedAt === base.current) return setSnap((s) => ({ ...s, procession: body.procession ?? null }));
        if (busy.current || pending.current) return;
        base.current = body.updatedAt;
        setSnap(body);
      } catch {
        // Offline: the next poll will catch up.
      }
    };
    const t = setInterval(() => void poll(), POLL_MS);
    const online = () => {
      if (pending.current) void flush();
      else void poll();
    };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', online);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', online);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [api, flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current || busy.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // ---- Actions --------------------------------------------------------------
  const items = snap.programme;
  // Done means it actually ran: the coordinator moved on from it. Never just "above the live item".
  const doneSet = new Set(snap.done ?? []);
  const withDone = (add: (string | null | undefined)[], drop: (string | null | undefined)[] = []) => {
    const next = new Set(doneSet);
    add.forEach((k) => k && !k.startsWith('ended:') && next.add(k));
    drop.forEach((k) => k && next.delete(k));
    return [...next];
  };
  const liveIndex = snap.liveKey ? items.findIndex((i) => i.id === snap.liveKey) : -1;
  // Auto-run (the default): until someone takes over, the clock moves the programme on and
  // guests see each item at its planned time. Taking over hands it to a person; they can hand it back.
  const isAuto = isAutoKey(snap.liveKey);
  // The night vigil and the funeral day run on their own: start, move through, finish.
  const todays = snap.journey.filter((st) => st.date === localDateKey());
  const vigilNight = todays.some((st) => st.type === 'vigil') && !todays.some((st) => st.type !== 'vigil');
  const hasVigil = items.some((i) => partOf(i) === 'vigil');
  const runDay: RunDay = liveIndex >= 0 ? dayOfPart(partOf(items[liveIndex])) : (chosenDay ?? (hasVigil && vigilNight ? 'vigil' : 'day'));
  const inDay = (i: ProgrammeItem) => dayOfPart(partOf(i)) === runDay;
  const firstItem = items.find(inDay) ?? null;
  const dayItems = items.filter(inDay);
  const autoState = isAuto && now ? liveProgrammeState({ mode: 'formal', items } as Parameters<typeof liveProgrammeState>[0], now, snap.liveKey, runDay === 'vigil' ? ['vigil'] : ['service', 'graveside']) : null;
  const dayPos = liveIndex >= 0 ? dayItems.indexOf(items[liveIndex]) : -1;
  const nextItem = liveIndex >= 0 ? (items.slice(liveIndex + 1).find(inDay) ?? null) : null;
  const dayDone = endedDay(snap.liveKey) === runDay;
  const funeralDone = snap.liveKey === FUNERAL_ENDED;
  const dayName = runDay === 'vigil' ? 'the vigil' : 'the service';
  const today = now ? localDateKey(now) : '';
  const todaysStops = snap.journey.filter((s) => s.date === today);

  // Leaving for the graveside: the last service item warns the MC, and one tap
  // finishes the service and starts sharing the procession, so guests' screens
  // hand over from the programme to the map.
  const procRef = useRef<ProcessionHandle>(null);
  const pinned = (s: Stop) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && !(s.lat === 0 && s.lng === 0);
  // The funeral day's stops: today's, or (running it on another day, e.g. a rehearsal) the service day's.
  const serviceDay = [...snap.journey].filter((s) => s.date && partsForStop(s).includes('service')).sort((a, b) => a.date.localeCompare(b.date))[0]?.date ?? '';
  const dayStops = [...(todaysStops.some((s) => partsForStop(s).includes('service')) ? todaysStops : snap.journey.filter((s) => s.date === serviceDay))].sort((a, b) =>
    a.time.localeCompare(b.time),
  );
  const serviceAt = dayStops.findIndex((s) => partsForStop(s).includes('service'));
  // Where the procession goes after the service (the cemetery or crematorium). The graveside can't start until it has left.
  const leaveTo = serviceAt >= 0 ? (dayStops.slice(serviceAt + 1).find((s) => partsForStop(s).includes('graveside')) ?? dayStops[serviceAt + 1] ?? null) : null;
  const canTrack = Boolean(leaveTo && pinned(leaveTo));
  const leftKey = leaveTo ? `left:${leaveTo.id}` : '';
  const departed = Boolean(leftKey && (doneSet.has(leftKey) || items.some((i) => partOf(i) === 'graveside' && (doneSet.has(i.id) || i.id === snap.liveKey))));
  const [gate, setGate] = useState<ProgrammeItem | null>(null);
  const [gateSure, setGateSure] = useState(false);
  const liveItem = liveIndex >= 0 ? items[liveIndex] : null;
  // Many MCs put the departure in the programme itself ("Procession to the cemetery").
  const isDeparture = (i: ProgrammeItem | null) => Boolean(i && /\b(procession|depart(ure|s|ing)?|leav(e|es|ing)|off to the (cemetery|grave))\b/i.test(i.title));
  const departureNext = Boolean(runDay === 'day' && leaveTo && isDeparture(nextItem));
  const lastBeforeLeaving = Boolean(
    runDay === 'day' && !departed && liveItem && leaveTo && !isDeparture(liveItem) && (departureNext || (partOf(liveItem) === 'service' && (!nextItem || partOf(nextItem) !== 'service'))),
  );
  const sharing = Boolean(snap.procession && snap.procession.status !== 'ENDED');
  const sharingTo = sharing ? (snap.journey.find((st) => st.id === snap.procession?.toStopId) ?? null) : null;
  const graveFirst = items.find((i) => partOf(i) === 'graveside') ?? null;
  const graveNext = runDay === 'day' && graveFirst && (dayDone || (liveItem && partOf(liveItem) === 'service' && lastBeforeLeaving)) ? graveFirst : null;

  /** Later stops today move with the programme when the toggle is on. */
  const stopShift = (minutes: number): { journey?: Stop[]; stopTimes?: Pending['stopTimes'] } => {
    if (!moveStops || !minutes) return {};
    const shifted = shiftTodaysStops(snap.journey, localDateKey(), new Date(), minutes);
    if (!shifted.length) return {};
    const byId = new Map(shifted.map((s) => [s.id, s]));
    const journey = snap.journey.map((s) => (byId.has(s.id) ? { ...s, time: byId.get(s.id)!.time, departTime: byId.get(s.id)!.departTime } : s));
    if (journeyOrderProblem(journey)) {
      toast('Today’s stops weren’t moved: that would put a stop before the one ahead of it. Adjust them below.', 'error');
      return {};
    }
    return { journey, stopTimes: byId };
  };

  const start = (key: string, opts: { left?: boolean } = {}) => {
    const target = items.find((i) => i.id === key);
    // The graveside comes after the procession: never jump straight there.
    if (target && leaveTo && partOf(target) === 'graveside' && !departed && !opts.left) {
      setGateSure(false);
      setGate(target);
      return;
    }
    // Their own "Procession to the cemetery" item counts as leaving.
    const leaving = Boolean(target && leaveTo && runDay === 'day' && !departed && isDeparture(target));
    const { items: next, delay } = startItem(items, key, new Date(), shiftOnStart);
    const stops = shiftOnStart ? stopShift(delay) : {};
    const done = withDone([snap.liveKey !== key ? snap.liveKey : null, opts.left || leaving ? leftKey : null], [key]);
    commit({ programme: next, liveKey: key, done, ...(stops.journey ? { journey: stops.journey } : {}) }, { programme: next, liveKey: key, done, stopTimes: stops.stopTimes });
    if (leaving && canTrack && leaveTo) procRef.current?.startTo(leaveTo.id);
    const title = items.find((i) => i.id === key)?.title ?? 'Item';
    if (shiftOnStart && delay > 0) toast(`${title} started ${delay} min late. Everything after it moved ${delay} min later.`);
    else if (shiftOnStart && delay < 0) toast(`${title} started ${-delay} min early. Everything after it moved earlier.`);
    else toast(`${title} is now showing as “happening now” for guests.`);
  };

  const finish = () => {
    const key = endedKey(runDay);
    const done = withDone([snap.liveKey]);
    commit({ liveKey: key, done }, { liveKey: key, done });
    toast(runDay === 'vigil' ? 'The vigil is finished. Guests now see a thank-you and tomorrow’s details.' : 'The service is finished. Guests keep seeing the rest of the day’s journey.');
  };

  const leave = () => {
    if (!leaveTo) return;
    setGate(null);
    if (isAuto) {
      // Auto-run keeps going by the clock; the departure is recorded and the procession shared.
      const done = withDone([leftKey]);
      commit({ done }, { done });
    } else if (departureNext && nextItem && !isDeparture(liveItem)) {
      // Their own departure item goes live, and the procession starts with it.
      const { items: next } = startItem(items, nextItem.id, new Date(), false);
      const done = withDone([snap.liveKey, leftKey], [nextItem.id]);
      commit({ programme: next, liveKey: nextItem.id, done }, { programme: next, liveKey: nextItem.id, done });
    } else {
      const key = endedKey('day');
      const done = withDone([snap.liveKey, leftKey]);
      commit({ liveKey: key, done }, { liveKey: key, done });
    }
    if (canTrack) {
      procRef.current?.startTo(leaveTo.id);
      toast(`Leaving for ${leaveTo.title}. Guests’ screens are switching to the procession map.`);
    } else toast(`Leaving for ${leaveTo.title}. Guests see that the procession is on the way. (Pin ${leaveTo.title} on the map to share it live next time.)`);
  };

  const arrive = (item: ProgrammeItem) => {
    procRef.current?.endIfSharing(`Arrived. Guests are back on the programme: ${item.title}.`);
    start(item.id);
  };

  const autoRun = () => {
    const done = withDone([snap.liveKey]);
    commit({ liveKey: AUTO_RUN, done }, { liveKey: AUTO_RUN, done });
    toast('Auto-run is on. Guests see each item as it comes up at its planned time. No one needs to tap.');
  };
  /**
   * Auto-run, moved on by hand: this item starts now and everything after it moves to
   * match, so the clock carries on from the new times. Hours off the plan (a rehearsal)
   * changes nothing.
   */
  const nextNow = (item: ProgrammeItem) => {
    if (leaveTo && partOf(item) === 'graveside' && !departed) {
      setGateSure(false);
      setGate(item);
      return;
    }
    const { items: next, delay } = startItem(items, item.id, new Date(), shiftOnStart);
    if (next === items) return toast('Practising before the day? Times stay as planned; on the day, Next moves them.');
    const stops = shiftOnStart ? stopShift(delay) : {};
    const prevKey = autoState?.current?.id;
    const done = withDone([prevKey && prevKey !== item.id ? prevKey : null], [item.id]);
    commit(
      { programme: next, liveKey: autoFrom(item.id), done, ...(stops.journey ? { journey: stops.journey } : {}) },
      { programme: next, liveKey: autoFrom(item.id), done, stopTimes: stops.stopTimes },
    );
    toast(
      delay > 0
        ? `${item.title} is on now, ${delay} min behind plan. What follows moved ${delay} min later; auto-run carries on.`
        : delay < 0
          ? `${item.title} is on now, ${-delay} min early. What follows moved earlier; auto-run carries on.`
          : `${item.title} is on now. Auto-run carries on.`,
    );
  };

  /** Back to running it by hand, from the item the clock is on (its time stays as planned). */
  const takeOver = () => {
    const key = autoState?.current?.id ?? null;
    commit({ liveKey: key }, { liveKey: key });
    toast(key ? 'You’re running it now. Tap Next as each item starts.' : 'Auto-run is off.');
  };

  const endFuneral = () => {
    if (!window.confirm('End the funeral? Guests will see a thank-you and where the refreshments and after-tears are.')) return;
    const done = withDone([snap.liveKey]);
    commit({ liveKey: FUNERAL_ENDED, done }, { liveKey: FUNERAL_ENDED, done });
  };

  const late = (minutes: number) => {
    // Everything not yet started moves: after the live item, or from the next timed item.
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    const from =
      liveIndex >= 0 ? items.findIndex((i, n) => n > liveIndex && inDay(i)) : items.findIndex((i) => inDay(i) && (toMinutes(i.time) ?? -1) >= nowMin);
    const hasProgramme = from >= 0 && from < items.length;
    const next = hasProgramme ? shiftFrom(items, from, minutes) : items;
    const stops = stopShift(minutes);
    if (!hasProgramme && !stops.stopTimes) return toast('There’s nothing still to come today to move.', 'error');
    commit({ programme: next, ...(stops.journey ? { journey: stops.journey } : {}) }, { ...(hasProgramme ? { programme: next } : {}), stopTimes: stops.stopTimes });
    toast(minutes > 0 ? `Everything still to come moved ${minutes} min later.` : `Everything still to come moved ${-minutes} min earlier.`);
  };

  const reorder = (from: number, to: number) => {
    if (from === to) return;
    const moved = items[from];
    const next = moveItem(items, from, to);
    // Moved further down, or to after the item on now: it hasn't happened yet.
    const liveAt = snap.liveKey ? next.findIndex((i) => i.id === snap.liveKey) : -1;
    const drop = next.filter((i, n) => doneSet.has(i.id) && ((i.id === moved.id && to > from) || (liveAt >= 0 && n > liveAt))).map((i) => i.id);
    if (drop.length) {
      const done = withDone([], drop);
      commit({ programme: next, done }, { programme: next, done });
    } else commit({ programme: next }, { programme: next });
  };

  // Deleting is one tap; a short Undo replaces the "are you sure?".
  const [undo, setUndo] = useState<{ title: string; programme: ProgrammeItem[]; liveKey: string | null } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remove = (item: ProgrammeItem) => {
    if (items.length <= 1) return toast('Keep at least one item in the programme.', 'error');
    const next = items.filter((i) => i.id !== item.id);
    const liveGone = snap.liveKey === item.id;
    setUndo({ title: item.title, programme: items, liveKey: snap.liveKey });
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 7000);
    commit({ programme: next, ...(liveGone ? { liveKey: null } : {}) }, { programme: next, ...(liveGone ? { liveKey: null } : {}) });
    setEditing(null);
  };
  const undoRemove = () => {
    if (!undo) return;
    commit({ programme: undo.programme, liveKey: undo.liveKey }, { programme: undo.programme, liveKey: undo.liveKey });
    setUndo(null);
    toast(`“${undo.title}” is back.`);
  };

  // Times out of order after the live item (e.g. early starts on an older version): offer to lay the rest out from now.
  const liveMin = liveItem ? toMinutes(liveItem.time) : null;
  const upcoming = liveIndex >= 0 ? items.slice(liveIndex + 1).filter(inDay) : [];
  const disordered = liveMin != null && upcoming.some((it, n) => {
    const m = toMinutes(it.time);
    const prev = n === 0 ? liveMin : toMinutes(upcoming[n - 1].time);
    return m != null && prev != null && m < prev;
  });
  const tidy = () => {
    if (liveMin == null) return;
    const lengths = durations(items);
    let t = liveMin + (lengths.get(liveItem!.id) ?? 10);
    const ids = new Set(upcoming.map((u) => u.id));
    const next = items.map((it) => {
      if (!ids.has(it.id)) return it;
      const out = { ...it, time: fromMinutes(t) };
      t += Math.min(lengths.get(it.id) ?? 10, 30);
      return out;
    });
    commit({ programme: next }, { programme: next });
    toast('The rest of the programme now runs in order from now.');
  };

  const saveEdit = (item: ProgrammeItem, afterIndex: number | null) => {
    if (!item.title.trim()) return toast('Give the item a title.', 'error');
    let next: ProgrammeItem[];
    if (afterIndex !== null) next = insertItem(items, afterIndex, item);
    else {
      if (!items.some((i) => i.id === item.id)) return toast('That item was removed on another phone.', 'error');
      const before = items.find((i) => i.id === item.id);
      next = items.map((i) => (i.id === item.id ? item : i));
      // Moved to another part of the day: file it under that part.
      if (before && partOf(before) !== partOf(item)) next = sortByPart(next);
    }
    commit({ programme: next }, { programme: next });
    setEditing(null);
  };

  const setStopTime = (stop: Stop, field: 'time' | 'departTime', value: string) => {
    if (field === 'time' && !value) return;
    const updated = { ...stop, [field]: value };
    if (updated.departTime && updated.departTime < updated.time) return toast('A stop can’t end before it starts.', 'error');
    const journey = snap.journey.map((s) => (s.id === stop.id ? updated : s));
    // The procession runs in order: never before the stop ahead of it has finished.
    const problem = journeyOrderProblem(journey);
    if (problem) return toast(problem, 'error');
    commit(
      { journey },
      { stopTimes: new Map([[stop.id, { id: stop.id, time: updated.time, departTime: updated.departTime }]]) },
    );
  };

  // ---- Drag and drop (pointer events: works with a finger or a mouse) -------
  const rows = useRef<(HTMLElement | null)[]>([]);
  // Side by side on a wide screen: when the live item moves, bring it into view
  // in the programme, unless someone is busy editing.
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!snap.liveKey || editing || !window.matchMedia('(min-width: 1024px)').matches) return;
    const row = listRef.current?.querySelector<HTMLElement>('.run-item.now');
    const r = row?.getBoundingClientRect();
    if (row && r && (r.top < 90 || r.bottom > window.innerHeight - 40)) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [snap.liveKey, editing]);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const onHandleDown = (e: React.PointerEvent, index: number) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ from: index, over: index });
  };
  const onHandleMove = (e: React.PointerEvent) => {
    if (!drag) return;
    let over = drag.over;
    rows.current.forEach((el, i) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (e.clientY > r.top && e.clientY < r.bottom) over = i;
    });
    const first = rows.current[0]?.getBoundingClientRect();
    const last = rows.current[items.length - 1]?.getBoundingClientRect();
    if (first && e.clientY < first.top) over = 0;
    if (last && e.clientY > last.bottom) over = items.length - 1;
    if (over !== drag.over) setDrag({ ...drag, over });
  };
  const onHandleUp = () => {
    if (drag) reorder(drag.from, drag.over);
    setDrag(null);
  };
  const order = drag ? moveItem(items, drag.from, drag.over) : items;

  // ---- Render ---------------------------------------------------------------
  if (revoked) {
    return (
      <div className="run-shell">
        <div className="note error" role="alert">
          <span>
            <strong>This run-sheet link has been switched off.</strong> The family reset it or the memorial was taken down. Ask them for the new link.
          </span>
        </div>
      </div>
    );
  }

  const clock = now ? now.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <div className="run-shell">
      <header className="run-top">
        <div>
          <span className="eyebrow plain">Funeral-day run-sheet</span>
          <h1 className="h3">{snap.name}</h1>
        </div>
        <div className="run-top-actions">
          <button className="btn sm" type="button" onClick={() => setHandover(window.location.href)}>
            Hand over · QR
          </button>
          <div className="run-status">
            {clock && <span className="run-clock">{clock}</span>}
            <SaveBadge state={save} onRetry={() => void flush()} />
          </div>
        </div>
      </header>

      {handover && (
        <div className="run-handover" role="dialog" aria-modal="true" aria-label="Open this run-sheet on another phone" onClick={() => setHandover(null)}>
          <div className="run-handover-card" onClick={(e) => e.stopPropagation()}>
            <span className="eyebrow plain">Hand over the run-sheet</span>
            <QrImage url={handover} label="QR code for this run-sheet" />
            <p>Scan with the other phone’s camera to open this run-sheet there. Both phones can run it together.</p>
            <p className="tiny muted">Only show this to people helping run the funeral. Anyone with it can change the programme.</p>
            <div className="row">
              <button
                className="btn sm"
                type="button"
                onClick={() => navigator.clipboard.writeText(handover).then(() => toast('Link copied.'), () => toast('Copy failed.', 'error'))}
              >
                Copy link
              </button>
              <button className="btn sm primary" type="button" onClick={() => setHandover(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {snap.status !== 'PUBLISHED' && (
        <div className="note warn" style={{ marginBottom: 14 }}>
          <span>
            <strong>The memorial isn’t published yet.</strong> You can prepare the running order here; guests see it once the family publishes.
          </span>
        </div>
      )}

      <div className="run-grid">
      <div className="run-side">
      {funeralDone ? (
        <section className="run-now run-thanks" aria-live="polite">
          <div className="k">The funeral has ended</div>
          <div className="t">Thank you. You carried the family through today.</div>
          <p className="run-note">
            Guests now see a thank-you, with directions to the refreshments{snap.journey.some((st) => st.type === 'aftertears') ? ' and, later, the after-tears' : ''}. Rest
            well.
          </p>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn on-night" type="button" onClick={() => commit({ liveKey: null }, { liveKey: null })}>
              Undo: the funeral isn’t over
            </button>
          </div>
        </section>
      ) : (
      <section className={`run-now${runDay === 'vigil' ? ' vigil' : ''}`} aria-live="polite">
        {hasVigil && liveIndex < 0 && (
          <div className="segmented on-night" role="group" aria-label="What are you running?">
            {(['vigil', 'day'] as const).map((d) => (
              <button key={d} type="button" aria-pressed={runDay === d} onClick={() => setChosenDay(d)}>
                {d === 'vigil' ? 'Night vigil' : 'Funeral day'}
              </button>
            ))}
          </div>
        )}
        {isAuto ? (
          <>
            <div className="k">{autoState?.holding ? 'Auto-run · holding until you tap Next' : 'Auto-run · following the planned times'}</div>
            <div className="t">{autoState?.current ? autoState.current.title : autoState?.next ? `Starts at ${autoState.next.time}` : 'Nothing more today'}</div>
            {autoState?.current?.presenter && <div className="p">{autoState.current.presenter}</div>}
            {autoState?.current && autoState.next && (
              <div className="run-upnext">
                <span>{autoState.holding ? 'Waiting' : 'Up next'}</span>
                {autoState.next.time && <b>{autoState.next.time}</b>}
                {autoState.next.title}
              </div>
            )}
            <p className="run-note" style={{ marginTop: 10 }}>
              {autoState?.holding
                ? `${autoState.current!.title} is running long, so it stays “happening now” for guests. Tap Next when it ends; the times after it follow.`
                : 'Guests see each item as “happening now” at its time. Moving on sooner or later? Tap Next: it starts now and the times after it follow.'}
            </p>
            <div className="row" style={{ marginTop: 14 }}>
              {(autoState?.current ? autoState.next : (autoState?.next ?? firstItem)) && (
                <button className="btn on-night primary" type="button" onClick={() => nextNow((autoState?.current ? autoState.next : (autoState?.next ?? firstItem))!)}>
                  {autoState?.current ? 'Next' : 'Start now'}: {(autoState?.current ? autoState.next : (autoState?.next ?? firstItem))!.title}
                </button>
              )}
              {autoState?.current && (
                <button className="btn on-night" type="button" onClick={takeOver}>
                  Run it by hand
                </button>
              )}
              {leaveTo && !departed && runDay === 'day' && autoState?.current && partOf(autoState.current) === 'service' && (!autoState.next || partOf(autoState.next) !== 'service') && (
                <button className="btn on-night candle" type="button" onClick={leave}>
                  Leave for {leaveTo.title} →
                </button>
              )}
              {runDay === 'day' && (
                <button className="btn on-night candle" type="button" onClick={endFuneral}>
                  End the funeral
                </button>
              )}
            </div>
          </>
        ) : liveIndex >= 0 ? (
          <>
            <div className="k">{runDay === 'vigil' ? 'Night vigil · happening now' : `${partLabel(partOf(items[liveIndex]))} · happening now`}</div>
            <div className="t">{items[liveIndex].title}</div>
            {items[liveIndex].presenter && <div className="p">{items[liveIndex].presenter}</div>}
            {dayItems.length > 1 && (
              <div className="run-progress">
                <div className="run-progress-bar" aria-hidden="true">
                  <span style={{ width: `${((dayPos + 1) / dayItems.length) * 100}%` }} />
                </div>
                <span>
                  {dayPos + 1} of {dayItems.length}
                </span>
              </div>
            )}
            {nextItem && !lastBeforeLeaving && (
              <div className="run-upnext">
                <span>Up next</span>
                {nextItem.time && <b>{nextItem.time}</b>}
                {nextItem.title}
                {nextItem.presenter && <em> · {nextItem.presenter}</em>}
              </div>
            )}
          </>
        ) : dayDone && sharing && runDay === 'day' ? (
          <>
            <div className="k">The procession · on the way</div>
            <div className="t">To {sharingTo?.title ?? 'the next stop'}</div>
            <div className="p">Guests are following the map. When you arrive, start the graveside and their screens switch back to the programme.</div>
          </>
        ) : dayDone ? (
          <>
            <div className="k">Finished</div>
            <div className="t">{runDay === 'vigil' ? 'The night vigil has ended. Thank you.' : 'The service has ended.'}</div>
          </>
        ) : (
          <>
            <div className="k">{runDay === 'vigil' ? 'Night vigil · not started' : 'Not started yet'}</div>
            <div className="t">{firstItem ? `Tap Start when ${dayName} begins.` : runDay === 'vigil' ? 'The vigil has no programme yet. Add items below.' : 'Add the first item below.'}</div>
          </>
        )}
        {lastBeforeLeaving && leaveTo && (
          <div className="run-leave" role="status">
            <span className="run-leave-k">Last item before leaving</span>
            <p>
              When this ends, tap <strong>{departureNext && nextItem ? nextItem.title : `Leave for ${leaveTo.title}`}</strong>. {departureNext ? 'It' : 'The service finishes and it'} starts
              sharing the procession from this phone, and guests’ screens switch to the map.
            </p>
          </div>
        )}
        {!isAuto && (
        <div className="row" style={{ marginTop: 14 }}>
          {liveIndex < 0 && dayDone && graveNext && leaveTo && !departed && (
            <button className="btn on-night candle" type="button" onClick={leave}>
              Leave for {leaveTo.title} →
            </button>
          )}
          {liveIndex < 0 && dayDone && graveNext && (departed || !leaveTo) && (
            <button className="btn on-night primary" type="button" onClick={() => arrive(graveNext)}>
              {sharing ? 'Arrived · start' : 'Start the graveside'}: {graveNext.title}
            </button>
          )}
          {liveIndex < 0 && firstItem && !(dayDone && graveNext) && (
            <button className="btn on-night primary" type="button" onClick={() => start(firstItem.id)}>
              {dayDone ? 'Start again' : 'Start'}: {firstItem.title}
            </button>
          )}
          {lastBeforeLeaving && leaveTo && (
            <button className="btn on-night candle" type="button" onClick={leave}>
              {departureNext && nextItem ? `${nextItem.title} →` : `Leave for ${leaveTo.title} →`}
            </button>
          )}
          {liveIndex >= 0 && nextItem && !lastBeforeLeaving && (
            <button className="btn on-night primary" type="button" onClick={() => start(nextItem.id)}>
              Next: {nextItem.title}
            </button>
          )}
          {liveIndex >= 0 && (
            <button className="btn on-night" type="button" onClick={finish}>
              {runDay === 'vigil' ? 'Finish the vigil' : lastBeforeLeaving ? 'Finish without the procession' : 'Finish the service'}
            </button>
          )}
          {runDay === 'day' && (liveIndex >= 0 || dayDone) && !lastBeforeLeaving && (
            <button className="btn on-night candle" type="button" onClick={endFuneral}>
              End the funeral
            </button>
          )}
          {liveIndex >= 0 && (
            <button className="btn on-night ghost" type="button" onClick={autoRun}>
              Back to auto-run
            </button>
          )}
        </div>
        )}
        {disordered && (
          <div className="run-leave" role="status">
            <span className="run-leave-k">Times out of order</span>
            <p>Some items after this one are timed earlier than it.</p>
            <button className="btn sm on-night" type="button" style={{ marginTop: 8 }} onClick={tidy}>
              Tidy the times from now
            </button>
          </div>
        )}
        {snap.status === 'PUBLISHED' && <p className="run-note">Guests with the memorial open see each change within about 5 seconds.</p>}
        {today && serviceDay && today !== serviceDay && (
          <p className="run-note">Practising before the day? Starting items here won’t change any of the programme’s times.</p>
        )}
      </section>
      )}

      {undo && (
        <div className="run-undo" role="status">
          <span>Deleted “{undo.title}”.</span>
          <button type="button" onClick={undoRemove}>
            Undo
          </button>
        </div>
      )}

      {gate && leaveTo && (
        <ConfirmSheet
          open
          title={`The procession to ${leaveTo.title} comes first`}
          points={[
            `${gate.title} is at the graveside. It unlocks once the procession has left for ${leaveTo.title}.`,
            canTrack
              ? 'Leaving starts sharing the procession from this phone, so guests can follow it on the map and see when it will arrive.'
              : `${leaveTo.title} has no map pin, so guests will see that the procession is on the way, without a live map.`,
          ]}
          confirm={`Leave for ${leaveTo.title} →`}
          tone="accent"
          onCancel={() => setGate(null)}
          onConfirm={leave}
        >
          <label className="confirm-check" style={{ background: 'transparent', padding: 0 }}>
            <input type="checkbox" checked={gateSure} onChange={(e) => setGateSure(e.target.checked)} />
            <span>
              We’re already at {leaveTo.title} (no procession today).{' '}
              {gateSure && (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    const g = gate;
                    setGate(null);
                    start(g.id, { left: true });
                  }}
                >
                  Start {gate.title} now
                </button>
              )}
            </span>
          </label>
        </ConfirmSheet>
      )}

      <ProcessionControl
        ref={procRef}
        token={token}
        journey={snap.journey}
        record={snap.procession ?? null}
        onRecord={(r) => setSnap((s) => ({ ...s, procession: r }))}
        onRevoked={() => setRevoked(true)}
      />

      <section className="run-late">
        <div>
          <strong>Running late?</strong>
          <span className="tiny muted"> Moves everything still to come.</span>
        </div>
        <div className="row">
          <button className="btn sm" type="button" onClick={() => late(-5)}>
            −5 min
          </button>
          {[5, 10, 15].map((m) => (
            <button key={m} className="btn sm" type="button" onClick={() => late(m)}>
              +{m} min
            </button>
          ))}
        </div>
        <div className="row">
          <label className="check-row small">
            <input type="checkbox" checked={shiftOnStart} onChange={(e) => setShiftOnStart(e.target.checked)} />
            When I tap Start, move the items after it too
          </label>
          <label className="check-row small">
            <input type="checkbox" checked={moveStops} onChange={(e) => setMoveStops(e.target.checked)} />
            Also move today’s later stops (e.g. the cemetery)
          </label>
        </div>
      </section>
      </div>

      <div className="run-main">
      <section>
        <div className="run-section-head">
          <h2 className="h3">Programme</h2>
          <span className="tiny muted">Drag ⠿ to reorder. Times follow the new order.</span>
        </div>
        <ol className="run-list" ref={listRef}>
          {order.map((item, i) => {
            const realIndex = items.findIndex((x) => x.id === item.id);
            const state = item.id === (isAuto ? autoState?.current?.id : snap.liveKey) ? 'now' : doneSet.has(item.id) ? 'done' : liveIndex >= 0 && realIndex === liveIndex + 1 ? 'next' : '';
            const isDragged = drag && items[drag.from]?.id === item.id;
            // A heading wherever the part of the day changes: night vigil, the service, the graveside.
            const partChanged = i === 0 ? partOf(item) !== 'service' || order.some((x) => partOf(x) !== 'service') : partOf(order[i - 1]) !== partOf(item);
            return (
              <Fragment key={item.id}>
              {partChanged && (
                <li className="run-part-head" aria-hidden="true">
                  {partLabel(partOf(item))}
                  {partStartLabel(partStart(snap.journey, items, partOf(item)), partOf(item)) && <span> · {partStartLabel(partStart(snap.journey, items, partOf(item)), partOf(item))}</span>}
                </li>
              )}
              <li ref={(el) => void (rows.current[i] = el)} className={`run-item ${state} ${isDragged ? 'dragging' : ''}`}>
                <button
                  type="button"
                  className="run-handle"
                  aria-label={`Drag to move ${item.title}`}
                  onPointerDown={(e) => onHandleDown(e, i)}
                  onPointerMove={onHandleMove}
                  onPointerUp={onHandleUp}
                  onPointerCancel={() => setDrag(null)}
                >
                  ⠿
                </button>
                <div className="run-time">{item.time || '—'}</div>
                <div className="run-body">
                  <span className="kind">
                    {programmeTypeLabel(item.type)}
                    {state === 'now' && <span className="pill live dot">Now</span>}
                    {state === 'next' && <span className="pill">Next</span>}
                    {state === 'done' && <span className="pill ok">Done</span>}
                    {item.hold && <span className="pill">Waits for the MC</span>}
                  </span>
                  <strong>{item.title}</strong>
                  {(item.presenter || item.detail) && <p>{[item.presenter, item.detail].filter(Boolean).join(' · ')}</p>}
                </div>
                <div className="run-actions">
                  {state !== 'now' && (
                    <button className={`btn sm ${state === 'done' ? '' : 'accent'}`} type="button" onClick={() => start(item.id)}>
                      {state === 'done' ? 'Restart' : 'Start'}
                    </button>
                  )}
                  <button className="btn sm" type="button" onClick={() => setEditing({ item, afterIndex: null })}>
                    Edit
                  </button>
                  <button className="icon-btn" type="button" aria-label={`Move ${item.title} up`} disabled={i === 0 || Boolean(drag)} onClick={() => reorder(i, i - 1)}>
                    ↑
                  </button>
                  <button className="icon-btn" type="button" aria-label={`Move ${item.title} down`} disabled={i === order.length - 1 || Boolean(drag)} onClick={() => reorder(i, i + 1)}>
                    ↓
                  </button>
                  <button className="icon-btn" type="button" aria-label={`Add an item after ${item.title}`} onClick={() => setEditing({ item: blank(partOf(item)), afterIndex: i })}>
                    +
                  </button>
                  <button className="icon-btn danger" type="button" aria-label={`Delete ${item.title}`} title="Delete" disabled={Boolean(drag)} onClick={() => remove(item)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
                    </svg>
                  </button>
                </div>
              </li>
              </Fragment>
            );
          })}
        </ol>
        {items.length === 0 && <div className="empty-line">No programme yet. Add the first item.</div>}
        <button className="btn block" type="button" style={{ marginTop: 12 }} onClick={() => setEditing({ item: blank(items.length ? partOf(items[items.length - 1]) : 'service'), afterIndex: items.length - 1 })}>
          + Add an item
        </button>
      </section>

      {todaysStops.length > 0 && (
        <section>
          <div className="run-section-head">
            <h2 className="h3">Today’s stops</h2>
            <span className="tiny muted">Guests see these times on the memorial.</span>
          </div>
          <div className="run-stops">
            {todaysStops.map((s) => (
              <div key={s.id} className="run-stop">
                <div>
                  <span className="kind">{stopLabel(s.type)}</span>
                  <strong>{s.title}</strong>
                </div>
                <label className="field">
                  <span className="tiny muted">Starts</span>
                  <input className="input" type="time" value={s.time} onChange={(e) => setStopTime(s, 'time', e.target.value)} />
                </label>
                <label className="field">
                  <span className="tiny muted">Ends</span>
                  <input className="input" type="time" value={s.departTime} onChange={(e) => setStopTime(s, 'departTime', e.target.value)} />
                </label>
              </div>
            ))}
          </div>
        </section>
      )}
      {todaysStops.length === 0 && snap.journey.length > 0 && (
        <p className="tiny muted">The funeral journey starts {fmtDate(snap.journey[0].date)}. Stop times you can adjust will appear here on the day.</p>
      )}
      </div>
      </div>

      {editing && (
        <ItemEditor
          key={editing.item.id}
          initial={editing.item}
          isNew={editing.afterIndex !== null}
          prev={editing.afterIndex !== null ? (items[editing.afterIndex] ?? null) : (items[items.findIndex((i) => i.id === editing.item.id) - 1] ?? null)}
          onCancel={() => setEditing(null)}
          onSave={(item) => saveEdit(item, editing.afterIndex)}
          onRemove={editing.afterIndex === null ? () => remove(editing.item) : undefined}
        />
      )}
    </div>
  );
}

function merge(older: Pending | null, newer: Pending | null): Pending | null {
  if (!older) return newer;
  if (!newer) return older;
  const stopTimes = older.stopTimes || newer.stopTimes ? new Map([...(older.stopTimes ?? []), ...(newer.stopTimes ?? [])]) : undefined;
  return {
    programme: newer.programme ?? older.programme,
    stopTimes,
    liveKey: newer.liveKey !== undefined ? newer.liveKey : older.liveKey,
    done: newer.done ?? older.done,
  };
}

function SaveBadge({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === 'saving') return <span className="save-state saving">Saving…</span>;
  if (state === 'offline')
    return (
      <button type="button" className="save-state error run-retry" onClick={onRetry}>
        No signal · will retry
      </button>
    );
  if (state === 'error')
    return (
      <button type="button" className="save-state error run-retry" onClick={onRetry}>
        Not saved · retry
      </button>
    );
  return <span className="save-state">Saved · guests see it</span>;
}

function ItemEditor({
  initial,
  isNew,
  prev,
  onSave,
  onCancel,
  onRemove,
}: {
  initial: ProgrammeItem;
  isNew: boolean;
  /** The item before it, so its time can be one tap: "+10 min". */
  prev: ProgrammeItem | null;
  onSave: (item: ProgrammeItem) => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const [item, setItem] = useState(initial);
  const set = <K extends keyof ProgrammeItem>(k: K, v: ProgrammeItem[K]) => setItem((i) => ({ ...i, [k]: v }));
  return (
    <div className="run-sheet-modal" role="dialog" aria-modal="true" aria-label={isNew ? 'Add a programme item' : 'Edit programme item'}>
      <form
        className="run-sheet-card"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...item, title: item.title.trim(), presenter: item.presenter.trim(), detail: item.detail.trim() });
        }}
      >
        <h2 className="h3">{isNew ? 'Add an item' : 'Edit item'}</h2>
        <div className="field">
          <label htmlFor="run-title">Title</label>
          <input id="run-title" className="input" value={item.title} maxLength={200} autoFocus onChange={(e) => set('title', e.target.value)} placeholder="e.g. Tribute from the grandchildren" />
        </div>
        <div className="field">
          <label htmlFor="run-part">Part of the day</label>
          <select id="run-part" className="select" value={item.part ?? 'service'} onChange={(e) => set('part', e.target.value as ProgrammePart)}>
            {PROGRAMME_PARTS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="run-type">Type</label>
            <select id="run-type" className="select" value={item.type} onChange={(e) => set('type', e.target.value as ProgrammeType)}>
              {Object.entries(PROGRAMME_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="run-time">Time</label>
            <input id="run-time" className="input" type="time" value={item.time} onChange={(e) => set('time', e.target.value)} />
            {prev?.time && <QuickPicks label={`Minutes after ${prev.title}`} picks={afterPicks(prev.time)} value={item.time} onPick={(v) => set('time', v)} />}
            {isNew && !item.time && <span className="hint">Leave empty to fit it in after the item above.</span>}
          </div>
        </div>
        <div className="field">
          <label htmlFor="run-presenter">Who</label>
          <input id="run-presenter" className="input" value={item.presenter} maxLength={200} onChange={(e) => set('presenter', e.target.value)} placeholder="Optional" />
        </div>
        <div className="field">
          <label htmlFor="run-detail">Note for guests</label>
          <input id="run-detail" className="input" value={item.detail} maxLength={1000} onChange={(e) => set('detail', e.target.value)} placeholder="Optional, e.g. Hymn 42, page 18" />
        </div>
        <label className="check">
          <input type="checkbox" checked={Boolean(item.hold)} onChange={(e) => set('hold', e.target.checked || undefined)} />
          <span>
            Wait for the MC: don’t move on at the next time
            <span className="hint" style={{ display: 'block' }}>Auto-run stays on it past the next item’s time until the MC taps Next (or an hour later). For a sermon or tributes that may run long.</span>
          </span>
        </label>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          {onRemove ? (
            <button className="btn sm danger" type="button" onClick={onRemove}>
              Remove item
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="btn" type="button" onClick={onCancel}>
              Cancel
            </button>
            <button className="btn primary" type="submit">
              {isNew ? 'Add' : 'Save'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
