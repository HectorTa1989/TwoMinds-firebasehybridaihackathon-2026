import { describe, expect, it } from 'vitest';
import { describeRedactions, Redactor } from '../src/core/redact.js';

const r = () => new Redactor();

describe('pattern redaction', () => {
  it('hides emails, SSN-like numbers and phone numbers', () => {
    const out = r().apply('Write jane.roe@example.com or call (555) 123-4567 / 555-123-4567. SSN 123-45-6789.');
    expect(out).not.toMatch(/jane\.roe|123-4567|123-45-6789/);
    expect(out).toMatch(/\[EMAIL 1\]/);
    expect(out).toMatch(/\[PHONE 1\]/);
  });

  it('hides long digit runs but never an amount', () => {
    const out = r().apply('Account 0012345678. Total $1,234,567.89 and 1234567.89 and €12 345,50');
    expect(out).not.toContain('0012345678');
    expect(out).toContain('$1,234,567.89');
    expect(out).toContain('1234567.89');
  });

  it('keeps dates written with dashes or spaces', () => {
    const t = 'Due 2026-12-01 20 days; paid 03-04-2026; next 12-01-26.';
    expect(r().apply(t)).toBe(t);
  });

  it('keeps ordinary dates, five-digit billing codes and short numbers', () => {
    const t = 'CPT 99213 on 03/04/2026, 12/01/2026 and 2026-12-01; copay $20.00; ICD-10 listed.';
    expect(r().apply(t)).toBe(t);
  });

  it('hides labelled IDs but keeps the label', () => {
    const out = r().apply('Policy # AB-4471 Claim number: 889012 Member ID XJ99-2231');
    expect(out).toMatch(/Policy # \[ID 1\]/);
    expect(out).toMatch(/Claim number: \[ID 2\]/);
    expect(out).not.toMatch(/4471|889012|2231/);
  });

  it('does not eat ordinary words after a label word', () => {
    const t = 'Your claim denied on review; file a complaint; the case stands.';
    expect(r().apply(t)).toBe(t);
  });

  it('hides mixed letter-digit codes', () => {
    expect(r().apply('Reference POL-883921 applies')).toBe('Reference [ID 1] applies');
  });

  it('hides a birthdate only when it is labelled as one', () => {
    const out = r().apply('DOB: 04/12/1988. Date of service 04/12/2026.');
    expect(out).toContain('DOB: [BIRTHDATE 1]');
    expect(out).toContain('Date of service 04/12/2026');
  });

  it('hides street addresses, PO boxes and state-ZIP endings', () => {
    const out = r().apply('Send to 1420 Oak Street Apt 4, Springfield, IL 62704 or P.O. Box 88.');
    expect(out).not.toMatch(/1420|62704|Box 88/);
  });

  it('takes the city with the state and ZIP, also after a tagged street', () => {
    expect(r().apply('Mail to Springfield, IL 62704.')).not.toContain('Springfield');
    expect(r().apply('Mail to North Little Rock, AR 72114-1234.')).not.toMatch(/Rock|72114/);
    const tagged = new Redactor([{ text: '123 Elm Street', kind: 'address' }]);
    expect(tagged.apply('123 Elm Street, Springfield, IL 62704')).not.toContain('Springfield');
  });

  it('does not treat an ordinary capitalised sentence as a city', () => {
    const out = r().apply('Total due: $45.00. Pay by 12/01/2026. Lab panel, CPT 80053.');
    expect(out).toContain('Total due');
    expect(out).toContain('Lab panel');
  });

  it('is deterministic and reuses a placeholder for repeats', () => {
    const red = r();
    const out = red.apply('a@b.co then a@b.co then c@d.co');
    expect(out).toBe('[EMAIL 1] then [EMAIL 1] then [EMAIL 2]');
    expect(red.total).toBe(2);
  });
});

describe('model-tagged spans', () => {
  it('hides tagged names wherever they appear, longest first', () => {
    const red = new Redactor([
      { text: 'Jane', kind: 'name' },
      { text: 'Jane Roe', kind: 'name' },
    ]);
    const out = red.apply('Patient Jane Roe. Dear jane, thanks.');
    expect(out).toBe('Patient [NAME 1]. Dear [NAME 2], thanks.');
  });

  it('ignores tags that are too short or too long to be safe', () => {
    const red = new Redactor([
      { text: 'Dr', kind: 'name' },
      { text: 'x'.repeat(300), kind: 'name' },
    ]);
    expect(red.apply('Dr Smith')).toBe('Dr Smith');
  });

  it('escapes regex characters in tagged text', () => {
    const red = new Redactor([{ text: 'A.B. (Smith)', kind: 'name' }]);
    expect(red.apply('Sent to A.B. (Smith) today')).toBe('Sent to [NAME 1] today');
  });

  it('labels organizations from Pass A as parties', () => {
    const red = new Redactor([{ text: 'Mercy General Hospital', kind: 'party' }]);
    expect(red.apply('From Mercy General Hospital')).toBe('From [PARTY 1]');
  });
});

describe('restore', () => {
  it('swaps placeholders back so the person reads real names', () => {
    const red = new Redactor([{ text: 'Mercy General', kind: 'party' }]);
    const sent = red.apply('Ask Mercy General about account 0012345678.');
    const answer = 'Please ask [PARTY 1] why [ID 1] shows two charges.';
    expect(sent).toContain('[PARTY 1]');
    expect(red.restore(answer)).toBe('Please ask Mercy General why 0012345678 shows two charges.');
  });
  it('leaves unknown placeholders alone', () => {
    expect(r().restore('see [NAME 9]')).toBe('see [NAME 9]');
  });
  it('does not confuse [NAME 1] with [NAME 10]', () => {
    const names = Array.from({ length: 11 }, (_, i) => ({ text: `Person${String.fromCharCode(65 + i)}${i}x`, kind: 'name' as const }));
    const red = new Redactor(names);
    red.apply(names.map((n) => n.text).join(' '));
    const original = (ph: string) => red.replacements.find((x) => x.placeholder === ph)!.original;
    expect(original('[NAME 10]')).not.toBe(original('[NAME 1]'));
    expect(red.restore('[NAME 10] and [NAME 1]')).toBe(`${original('[NAME 10]')} and ${original('[NAME 1]')}`);
  });
});

describe('summary text', () => {
  it('describes counts in words', () => {
    expect(describeRedactions({ name: 2, id: 1 })).toBe('2 names, 1 ID-like number');
    expect(describeRedactions({})).toBe('nothing');
  });
});
