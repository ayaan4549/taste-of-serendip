import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeChanges, describeSubject, menuOf, type HistoryContext } from './history.ts'

const ctx: HistoryContext = {
  templates: [{ id: 't1', title: 'Sample menu A' }],
  meals: [{ id: 'm1', template_id: 't1', meal_type: 'chicken', main_dish_name: 'Sample chicken main' }],
  dishes: [{ id: 'd1', template_id: 't1', role: 'vegetable_1', name: 'Sample vegetable' }],
  mealTypes: [{ code: 'chicken', name: 'Chicken' }],
}

test('publishing, prices and photos read as plain sentences', () => {
  assert.deepEqual(describeChanges('ol_day_templates', 'update', { is_published: { from: false, to: true } }), ['Published'])
  assert.deepEqual(describeChanges('ol_day_meals', 'update', { price_pence: { from: null, to: 1049 } }), ['Price for this day: default → £10.49'])
  assert.deepEqual(describeChanges('ol_meal_types', 'update', { default_price_pence: { from: 949, to: 999 } }), ['Default price: £9.49 → £9.99'])
  assert.deepEqual(describeChanges('ol_day_meals', 'update', { photo_path: { from: null, to: 'office-lunch/x.jpg' } }), ['Photo added'])
})

test('recipe text is not copied into the history, and a cleared sign-off is summarised once', () => {
  const lines = describeChanges('ol_day_meals', 'update', {
    recipe: { from: 'secret old', to: 'secret new' }, recipe_ok: { from: true, to: false }, ingredients_ok: { from: true, to: false },
    allergens_ok: { from: true, to: false }, portion_ok: { from: true, to: false }, approved_at: { from: 'x', to: null },
  })
  assert.deepEqual(lines, ['Recipe changed', 'Sign-off cleared because the dish changed'])
  assert.ok(!lines.join(' ').includes('secret'))
})

test('single approvals and vegetarian checks are named', () => {
  assert.deepEqual(describeChanges('ol_day_dishes', 'update', { veg_preparation_ok: { from: false, to: true } }), ['Separate-preparation check approved'])
})

test('subjects name the menu, meal type and dish, including deleted ones', () => {
  assert.equal(describeSubject({ action: 'update', table_name: 'ol_day_meals', record_id: 'm1', changes: {} }, ctx).subject, 'Chicken: Sample chicken main')
  assert.equal(describeSubject({ action: 'delete', table_name: 'ol_day_dishes', record_id: 'gone', changes: { role: 'dessert', name: 'Old dessert', template_id: 't1' } }, ctx).subject, 'Dessert: Old dessert')
  assert.equal(describeSubject({ action: 'insert', table_name: 'ol_day_templates', record_id: 't9', changes: { title: 'New menu', week: 2, weekday: 3 } }, ctx).subject, 'New menu (Week 2 · Wednesday)')
  assert.equal(describeSubject({ action: 'update', table_name: 'ol_day_templates', record_id: 't1', changes: { title: { from: 'Old', to: 'Sample menu A' } } }, ctx).subject, 'Sample menu A')
  assert.equal(describeSubject({ action: 'update', table_name: 'ol_meal_types', record_id: 'chicken', changes: {} }, ctx).subject, 'Chicken')
})

test('changes are linked to their menu', () => {
  assert.equal(menuOf({ action: 'update', table_name: 'ol_day_dishes', record_id: 'd1', changes: {} }, ctx), 't1')
  assert.equal(menuOf({ action: 'delete', table_name: 'ol_day_meals', record_id: 'x', changes: { template_id: 't1' } }, ctx), 't1')
  assert.equal(menuOf({ action: 'update', table_name: 'ol_settings', record_id: '1', changes: {} }, ctx), null)
})

test('back-to-back sign-off ticks on one dish read as one entry', async () => {
  const { groupEntries } = await import('./history.ts')
  const row = (id: number, field: string, at: string) => ({ id, actor_email: 'a@x', action: 'update', table_name: 'ol_day_dishes', record_id: 'd1', changes: { [field]: { from: false, to: true } }, created_at: at })
  const g = groupEntries([row(3, 'portion_ok', '2026-12-07T08:35:30Z'), row(2, 'allergens_ok', '2026-12-07T08:35:10Z'), row(1, 'recipe_ok', '2026-12-07T08:34:50Z'), row(0, 'recipe_ok', '2026-12-06T08:00:00Z')])
  assert.equal(g.length, 2)
  assert.deepEqual(g[0].lines, ['Portion approved', 'Allergens approved', 'Recipe approved'])
})

test('calendar changes name the day and the item', () => {
  assert.equal(describeSubject({ action: 'insert', table_name: 'ol_date_dish_status', record_id: '2026-12-08 · dessert', changes: { unavailable: true } }, ctx).subject, 'Tue 8 Dec · Dessert unavailable')
  assert.equal(describeSubject({ action: 'insert', table_name: 'ol_date_meal_status', record_id: '2026-12-08 · chicken', changes: { sold_out: true } }, ctx).subject, 'Tue 8 Dec · Chicken sold out')
})

test('publishing and unpublishing are never merged', async () => {
  const { groupEntries } = await import('./history.ts')
  const pub = (id: number, to: boolean) => ({ id, actor_email: 'a@x', action: 'update', table_name: 'ol_day_templates', record_id: 't1', changes: { is_published: { from: !to, to } }, created_at: '2026-12-07T08:35:00Z' })
  assert.equal(groupEntries([pub(2, false), pub(1, true)]).length, 2)
})
