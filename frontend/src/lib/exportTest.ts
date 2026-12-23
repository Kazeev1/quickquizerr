import api from '../api/client';

/**
 * Downloads the question bank of a test as a text file.
 * Goes through `api`, not a plain link: a link carries no token, so the server
 * would log every download in the journal as anonymous.
 */
export async function downloadTestBank(testId: number | string): Promise<void> {
  const { data, headers } = await api.get<Blob>(`/tests/${testId}/export`, { responseType: 'blob' });
  const name = /filename\*=UTF-8''([^;]+)/.exec(String(headers['content-disposition'] || ''))?.[1];
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name ? decodeURIComponent(name) : 'test.txt';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
