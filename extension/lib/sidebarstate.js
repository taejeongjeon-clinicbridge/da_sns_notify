(function (root) {
  const THREAD_LIMIT = 50;

  function createSidebarState(open) {
    return { open: open === true, hiddenByDialog: false, threads: Object.create(null) };
  }

  function createThread() {
    return {
      view: 'list',
      list: { status: 'idle', items: [], fetchedAt: null },
      detailId: null,
      cardUi: Object.create(null),
      paste: null,
      form: null,
      pendingBubble: null,
      itemsEdit: null
    };
  }

  function keyPart(id) {
    return id.replace(/%/g, '%25').replace(/\|/g, '%7C');
  }

  function canEvict(thread) {
    return !thread.form && !thread.paste && !thread.itemsEdit && !thread.pendingBubble &&
      thread.list.status !== 'loading' && !Object.values(thread.cardUi).some(ui => ui.busy);
  }

  function getThread(state, assetId, threadId) {
    if (typeof assetId !== 'string' || !assetId.trim() || typeof threadId !== 'string' || !threadId.trim()) {
      return null;
    }

    const key = keyPart(assetId) + '|' + keyPart(threadId);
    const threads = state.threads;
    const thread = threads[key] || createThread();

    // Reinserting moves this thread to the end of the object’s insertion order.
    delete threads[key];
    threads[key] = thread;
    const keys = Object.keys(threads);
    let excess = keys.length - THREAD_LIMIT;
    for (const oldest of keys) {
      if (excess <= 0) break;
      if (oldest !== key && canEvict(threads[oldest])) {
        delete threads[oldest];
        excess--;
      }
    }
    return thread;
  }

  function upsertReservation(thread, reservation) {
    const items = thread.list.items;
    const index = items.findIndex(item => item.id === reservation.id);
    if (index === -1) items.unshift(reservation);
    else items[index] = reservation;
  }

  root.createSidebarState = createSidebarState;
  root.getThread = getThread;
  root.upsertReservation = upsertReservation;
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}));
