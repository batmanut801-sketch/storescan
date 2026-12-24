import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoreApi } from 'zustand';

/**
 * Whose data the saved store holds. When the person changes, the store goes back to its
 * initial state, so the next person on this phone never sees what the last one kept: at
 * once when a different person signs in, and right after Supabase has told the app's
 * screens when the person signs out.
 *
 * Who is signed in is read from the session Supabase keeps in AsyncStorage
 * (`sb-<project>-auth-token`, the client the auth skill sets up). An app without
 * sign-in never writes that key, so nothing here changes it.
 */
export type Account = string | null;

const SESSION_KEY = /^sb-[a-z0-9]+-auth-token$/;

function accountIn(session: string | null | undefined): Account {
  if (!session) return null;
  try {
    const id = (JSON.parse(session) as { user?: { id?: unknown } } | null)?.user?.id;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

let current: Account | undefined;
/** Whose data the store was given when it loaded: storage.ts reports it, trackLoading settles it. */
let loaded: Account = null;
let store: Pick<StoreApi<unknown>, 'getInitialState' | 'setState'> | undefined;

/**
 * Who is signed in now: read once from the saved session, then kept up to date below.
 * undefined when the session could not be read: then nothing is cleared or recorded.
 */
let reading: Promise<Account | undefined> | undefined;
export function signedInAccount(): Promise<Account | undefined> {
  reading ??= (async () => {
    try {
      const key = (await AsyncStorage.getAllKeys()).find((name) => SESSION_KEY.test(name));
      const found = key ? accountIn(await AsyncStorage.getItem(key)) : null;
      // A sign-in or sign-out while reading wins over what was read; null means signed out.
      if (current === undefined) current = found;
    } catch (error) {
      console.error('Could not read who is signed in', error);
    }
    return current;
  })();
  return reading;
}

/** Who is signed in as far as known now; undefined until the first read. */
export const accountNow = (): Account | undefined => current;

/** Data made while signed out goes with the person who signs in next; an account's data stays with it. */
export const belongsTo = (owner: Account, account: Account | undefined) =>
  account === undefined || owner === null || owner === account;

/** Set while another tab's change is applied here: that tab saves, this one must not save over it. */
let quiet = false;
/**
 * Set from a sign-out until the store has started fresh. Supabase removes the session before it
 * tells the app's screens, so emptying the store at once would let code that reacts to the store
 * (a sync, say) act for the person who just left, with no session. Nothing is saved meanwhile:
 * the last person's data must not be saved again as data made signed out.
 */
let resetDue = false;
export const savingPaused = () => quiet || resetDue;

function startFresh() {
  resetDue = false;
  store?.setState(store.getInitialState(), true);
}

/** AsyncStorage calls in flight: Supabase tells the screens only after its last one. */
let busy = 0;
/** After a sign-out, start fresh in the first task that finds AsyncStorage idle. */
function startFreshWhenTold() {
  setTimeout(() => {
    if (resetDue && busy === 0) startFresh();
  }, 0);
}

function changeTo(next: Account, here = true) {
  // Until who is signed in has been read, the data on screen is whose it was when it loaded.
  const before = current === undefined ? loaded : current;
  current = next;
  if (!store) return;
  quiet = !here;
  try {
    // A sign-out still waiting to start fresh goes first, whatever comes next, even news of the
    // same sign-out from another tab: that tab may have saved since, and this one must not save over it.
    if (resetDue) startFresh();
    if (before === next) return;
    // Moving from signed out to an account keeps the data; saving it again records whose it is now.
    if (before === null) store.setState({});
    // Signed out here: start fresh once Supabase has told the screens (see resetDue).
    else if (next === null && here) {
      resetDue = true;
      startFreshWhenTold();
    }
    // Another person signed in, or another tab signed out: start again from the initial state now.
    else startFresh();
  } finally {
    quiet = false;
  }
}

/** Starts fresh when the person changes. useAppStore.ts calls it once with the saved store. */
export function startFreshForEachAccount(saved: Pick<StoreApi<unknown>, 'getInitialState' | 'setState'>) {
  store = saved;
}

export function noteLoaded(owner: Account) {
  loaded = owner;
}

/** Whose the data being saved is: when who is signed in could not be read, it stays whose it was. */
export const ownerToSave = (): Account => (current === undefined ? loaded : current);

/** After the load: the person may have changed while it ran, and data made signed out is now theirs. */
export function settleLoaded() {
  if (current === undefined || !store) return;
  if (!belongsTo(loaded, current)) startFresh();
  else if (loaded !== current) store.setState({});
}

// Supabase writes the session on sign-in and every token refresh, and removes it on
// sign-out or when the session can no longer be refreshed. Watching those writes lets the
// store follow the person at the moment they change, whatever the app's screens do.
type Watched = typeof AsyncStorage & { __accountWatched?: true };
const watched = AsyncStorage as Watched;
if (!watched.__accountWatched) {
  watched.__accountWatched = true;
  const { getItem, getAllKeys, setItem, removeItem, clear } = AsyncStorage;
  // Counts the call while it runs; a sign-out's fresh start waits for the calls after it.
  const counted = async <T>(call: () => Promise<T>): Promise<T> => {
    busy += 1;
    try {
      return await call();
    } finally {
      busy -= 1;
      if (resetDue) startFreshWhenTold();
    }
  };
  watched.getItem = (key, callback) => counted(() => getItem.call(AsyncStorage, key, callback));
  watched.getAllKeys = (callback) => counted(() => getAllKeys.call(AsyncStorage, callback));
  // A change applies once the write succeeds. Another person signing in starts fresh before
  // Supabase tells the app's screens; a sign-out, once it has told them.
  watched.setItem = (key, value, callback) =>
    counted(async () => {
      await setItem.call(AsyncStorage, key, value, callback);
      if (SESSION_KEY.test(key)) changeTo(accountIn(value));
    });
  watched.removeItem = (key, callback) =>
    counted(async () => {
      await removeItem.call(AsyncStorage, key, callback);
      if (SESSION_KEY.test(key)) changeTo(null);
    });
  watched.clear = (callback) =>
    counted(async () => {
      await clear.call(AsyncStorage, callback);
      changeTo(null);
    });
  // On the web, a sign-in or sign-out in another tab of the app arrives as a storage event.
  type StorageEvent = { key: string | null; newValue: string | null };
  const page = globalThis as { addEventListener?: (type: 'storage', listener: (event: StorageEvent) => void) => void };
  page.addEventListener?.('storage', (event) => {
    if (event.key === null) changeTo(null, false);
    else if (SESSION_KEY.test(event.key)) changeTo(accountIn(event.newValue), false);
  });
}
