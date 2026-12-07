import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const page = read('src/features/reminders/RemindersPage.tsx');
const homeCard = read('src/features/reminders/RemindersHomeCard.tsx');
const addButton = read('src/features/reminders/AddReminderButton.tsx');
const push = read('src/features/reminders/push.ts');

describe('D1 reminders UI cutover', () => {
  it('uses Worker/D1 for calendar, selected-day and linked-shipment reads on D1 hosts', () => {
    expect(page).toContain("'/api/reminders/calendar?'");
    expect(page).toContain("'/api/reminders?'+params.toString()");
    expect(page).toContain("'/api/shipments/labels?'+params.toString()");
  });

  it('uses D1 for editor updates, assignees, entity lookup and checklist operations', () => {
    expect(page).toContain("'/api/reminders/assignees'");
    expect(page).toContain("'/api/reminders/search-entities?q='");
    expect(page).toContain("'/api/reminders/'+encodeURIComponent(reminder.id)+'/checklist'");
    expect(page).toContain("{method:'PATCH',body:d1JsonBody(patch)}");
    expect(page).toContain("{method:'DELETE'}");
  });

  it('uses D1 for the home reminder card, contextual create action and preference persistence', () => {
    expect(homeCard).toContain("'/api/reminders/overview?'");
    expect(addButton).toContain("d1OperationalRequest('/api/reminders'");
    expect(push).toContain("'/api/reminders/preferences'");
  });
});
