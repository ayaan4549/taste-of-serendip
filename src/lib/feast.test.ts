import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duplicateExtraNames, feastUnitPrice, groupsFor, missing, norm, offered, premiumTotal, quantityLimits, toChoices, PORK_WORDS } from './feast.ts'
import type { FeastConfig, FeastGroup, FeastOption, MenuItem } from './types.ts'

const opt = (id: string, kind: FeastOption['kind'], extra: Partial<FeastOption> = {}): FeastOption => ({
  id, group_id: '', name: id, description: null, kind, premium_pence: 0, linked_menu_item_id: null, halal_verified: false,
  halal_note: null, is_available: true, daily_limit: null, sort_order: 0, ...extra,
})
const grp = (id: string, min: number, max: number, options: FeastOption[], extra: Partial<FeastGroup> = {}): FeastGroup => ({
  id, menu_item_id: 'feast', heading: id, help_text: null, min_choices: min, max_choices: max, allow_repeats: false,
  variant_ids: null, sort_order: 0, is_active: true, feast_choice_options: options, ...extra,
})

const ceylon: FeastConfig = {
  menu_item_id: 'ceylon', pricing_mode: 'per_feast', price_per_person_pence: null, min_people: null, max_people: null, max_per_order: null, halal_confirmed: true,
  groups: [
    grp('main', 1, 1, [opt('rice', 'base'), opt('hoppers', 'base')], { sort_order: 1 }),
    grp('veg', 2, 2, [opt('dhal', 'vegetarian'), opt('beet', 'vegetarian'), opt('greens', 'vegan')], { sort_order: 2 }),
    grp('protein', 1, 1, [opt('chicken', 'poultry', { halal_verified: true }), opt('fish', 'fish'), opt('mutton', 'meat', { halal_verified: true, premium_pence: 200 }), opt('beef-unverified', 'meat')], { sort_order: 3 }),
    grp('family-extra', 1, 1, [opt('fish2', 'fish')], { sort_order: 4, variant_ids: ['family'] }),
  ],
}

test('1 main, exactly 2 veg, 1 meat or fish: complete selection has nothing missing', () => {
  const g = groupsFor(ceylon, 'individual')
  assert.deepEqual(g.map((x) => x.id), ['main', 'veg', 'protein'])
  assert.deepEqual(missing(g, { main: { rice: 1 }, veg: { dhal: 1, beet: 1 }, protein: { fish: 1 } }), [])
})

test('only one vegetable is reported as missing; three is too many', () => {
  const g = groupsFor(ceylon, 'individual')
  assert.deepEqual(missing(g, { main: { rice: 1 }, veg: { dhal: 1 }, protein: { fish: 1 } }), ['1 more for "veg"'])
  assert.deepEqual(missing(g, { main: { rice: 1 }, veg: { dhal: 1, beet: 1, greens: 1 }, protein: { fish: 1 } }), ['1 too many for "veg"'])
})

test('groups limited to a size only appear for that size', () => {
  assert.equal(groupsFor(ceylon, 'family').length, 4)
  assert.equal(groupsFor(ceylon, 'individual').length, 3)
})

test('meat without halal-verified supplier is never offered; fish always can be', () => {
  const names = offered(ceylon.groups[2]).map((o) => o.id)
  assert.deepEqual(names, ['chicken', 'fish', 'mutton'])
})

test('options switched off by the admin are hidden from customers', () => {
  const g = grp('curry', 1, 1, [opt('chicken', 'poultry', { halal_verified: true }), opt('fish', 'fish', { is_available: false })])
  assert.deepEqual(offered(g).map((o) => o.id), ['chicken'])
})

test('premium charges add to the price, and choices snapshot carries them', () => {
  const g = groupsFor(ceylon, 'individual')
  const sel = { main: { rice: 1 }, veg: { dhal: 1, beet: 1 }, protein: { mutton: 1 } }
  assert.equal(premiumTotal(g, sel), 200)
  const c = toChoices(g, sel)
  assert.equal(c.length, 4)
  assert.equal(c.find((x) => x.option_id === 'mutton')?.premium_pence, 200)
})

test('Ceylon keeps its size prices; unpriced feast stays unpriced (null)', () => {
  const item = { base_price_pence: 1499 } as MenuItem
  assert.equal(feastUnitPrice(item, ceylon, { price_pence: 5500 } as MenuItem['item_variants'][0]), 5500)
  const unpriced = { base_price_pence: null } as MenuItem
  assert.equal(feastUnitPrice(unpriced, { ...ceylon, menu_item_id: 'mm' }, { price_pence: null } as MenuItem['item_variants'][0]), null)
  assert.equal(feastUnitPrice(unpriced, { ...ceylon, pricing_mode: 'per_person', price_per_person_pence: null }, null), null)
})

test('per-person limits', () => {
  assert.deepEqual(quantityLimits({ ...ceylon, pricing_mode: 'per_person', min_people: 4, max_people: 20 }), { min: 4, max: 20 })
  assert.deepEqual(quantityLimits({ ...ceylon, max_per_order: 3 }), { min: 1, max: 3 })
})

test('pork words are blocked, but names like Hambantota or Hamid are not', () => {
  for (const bad of ['Pork curry', 'Devilled bacon', 'ham sandwich', 'Lard roti']) assert.ok(PORK_WORDS.test(bad), bad)
  for (const ok of ['Hambantota fish curry', "Hamid's babath", 'Champignon', 'Ceylon chicken']) assert.ok(!PORK_WORDS.test(ok), ok)
})

test('a free "Beef Curry" extra is hidden once the feast offers Beef curry as a choice', () => {
  const cfg = { ...ceylon, groups: [grp('curry', 1, 1, [opt('b', 'meat', { name: 'Beef curry', halal_verified: true })])] }
  const d = duplicateExtraNames(cfg)
  assert.ok(d.has(norm('Beef Curry')))
  assert.ok(d.has(norm('  beef   CURRY ')))
  assert.ok(!d.has(norm('Extra papadam')))
  assert.equal(duplicateExtraNames({ ...ceylon, groups: [] }).size, 0) // no choice groups: extra stays as it is today
})
