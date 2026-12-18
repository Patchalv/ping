import { describe, expect, it } from 'vitest';
import { threadLink } from './thread-link';

const channelId = '8e62f32f-d3b7-4f4d-86bd-b26c496b26b5';
const threadId = '3e07f4c5-0c72-4a1a-89e3-e2478c0cd34c';
const responseId = '00000000-0000-4000-8000-000000000301';

describe('threadLink', () => {
  it('builds an absolute Thread link', () => {
    expect(threadLink('https://ping.sparklanguages.com', { channelId, threadId })).toBe(
      'https://ping.sparklanguages.com/channels/8e62f32f-d3b7-4f4d-86bd-b26c496b26b5/threads/3e07f4c5-0c72-4a1a-89e3-e2478c0cd34c',
    );
  });

  it('builds a Thread Response link with the response search param', () => {
    expect(threadLink('http://localhost:5173', { channelId, threadId, responseId })).toBe(
      'http://localhost:5173/channels/8e62f32f-d3b7-4f4d-86bd-b26c496b26b5/threads/3e07f4c5-0c72-4a1a-89e3-e2478c0cd34c?response=00000000-0000-4000-8000-000000000301',
    );
  });
});
