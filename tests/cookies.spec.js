// Unit tests for the cookie converter (no browser needed).
const { test, expect } = require('@playwright/test');
const { convertCookies, parseNetscape } = require('../scripts/cookies');

test('converts a Cookie-Editor style JSON export', () => {
  const input = [
    {
      name: 'c_user', value: '123456', domain: '.facebook.com', path: '/',
      expirationDate: 1900000000.5, sameSite: 'no_restriction', secure: true,
      httpOnly: true, hostOnly: false, session: false,
    },
    { name: 'xs', value: 'abc%3D', domain: '.facebook.com' },
  ];

  const out = convertCookies(input);

  expect(out).toHaveLength(2);
  expect(out[0]).toEqual({
    name: 'c_user',
    value: '123456',
    domain: '.facebook.com',
    path: '/',
    sameSite: 'None',
    httpOnly: true,
    secure: true,
    expires: 1900000000.5,
  });
  // Defaults: path '/', sameSite Lax, no expiry.
  expect(out[1]).toMatchObject({ name: 'xs', path: '/', sameSite: 'Lax' });
  expect(out[1]).not.toHaveProperty('expires');
});

test('parses a Netscape cookies.txt export', () => {
  const text = [
    '# Netscape HTTP Cookie File',
    '#HttpOnly_.facebook.com\tTRUE\t/\tTRUE\t1900000000\tc_user\t123456',
    '.facebook.com\tTRUE\t/\tFALSE\t0\tsb\txyz',
    '',
  ].join('\n');

  const out = parseNetscape(text);

  expect(out).toHaveLength(2);
  expect(out[0]).toMatchObject({
    name: 'c_user', domain: '.facebook.com', path: '/', secure: true, httpOnly: true, expires: 1900000000,
  });
  expect(out[1]).toMatchObject({ name: 'sb', secure: false, httpOnly: false });
  expect(out[1]).not.toHaveProperty('expires');
});
