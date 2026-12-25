import { act, renderHook, waitFor } from '@testing-library/react-native';
import { usePrivacyLabels } from '@/hooks/usePrivacyLabels';
import { useAppStore } from '@/store/useAppStore';

const TRACKS_PAGE = '<div aria-label="Data Used to Track You"></div>';
const NONE_PAGE = '<div aria-label="Data Not Collected"></div>';

const reply = (body: string, init: { status?: number; url?: string } = {}): Response => {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    url: init.url ?? 'https://apps.apple.com/us/app/test/id1',
    text: async () => body,
  } as unknown as Response;
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const originalFetch = globalThis.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAppStore.setState({ privacy: {} });
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

test('starts label lookups for the whole result list without scrolling, two requests at a time', async () => {
  const first = deferred<Response>();
  const second = deferred<Response>();
  const third = deferred<Response>();
  fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);

  const ids = ['101', '102', '103'];
  const { result } = renderHook(() => usePrivacyLabels(ids, true));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(result.current).toMatchObject({ checking: true, done: 0, total: 3, failed: 0 });
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
    'https://apps.apple.com/us/app/id101',
    'https://apps.apple.com/us/app/id102',
  ]);

  await act(async () => {
    first.resolve(reply(TRACKS_PAGE));
  });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(result.current).toMatchObject({ checking: true, done: 1, total: 3 }));
  expect(useAppStore.getState().privacy['101']?.label).toBe('tracks');

  await act(async () => {
    second.resolve(reply(NONE_PAGE));
    third.resolve(reply(NONE_PAGE));
  });
  await waitFor(() => expect(result.current).toMatchObject({ checking: false, done: 3, total: 3, failed: 0 }));
  expect(useAppStore.getState().privacy['102']?.label).toBe('none');
  expect(useAppStore.getState().privacy['103']?.label).toBe('none');
});

test('does not fetch while the ads chip is off', async () => {
  renderHook(() => usePrivacyLabels(['401', '402'], false));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

test('stores the failure reason and counts failed apps in the progress', async () => {
  fetchMock.mockImplementation(async () => reply('<html><body>No privacy label</body></html>'));
  const ids = ['201', '202'];
  const { result } = renderHook(() => usePrivacyLabels(ids, true));
  await waitFor(() => expect(result.current).toMatchObject({ checking: false, done: 2, total: 2, failed: 2, failure: 'no-label' }));
  expect(fetchMock).toHaveBeenCalledTimes(6);
  expect(useAppStore.getState().privacy['201']).toMatchObject({ label: 'unknown', failure: 'no-label' });
  expect(useAppStore.getState().privacy['202']).toMatchObject({ label: 'unknown', failure: 'no-label' });
});

test('a 429 pauses the queue and keeps the blocked reason code', async () => {
  fetchMock.mockImplementation(async () => reply('', { status: 429 }));
  const ids = ['301', '302', '303'];
  const { result } = renderHook(() => usePrivacyLabels(ids, true));
  await waitFor(() => expect(result.current).toMatchObject({ checking: false, done: 3, total: 3, failed: 3, failure: 'blocked' }));
  // The first two requests ran together; the third was skipped during the pause.
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(useAppStore.getState().privacy['303']).toMatchObject({ label: 'unknown', failure: 'blocked' });
});
