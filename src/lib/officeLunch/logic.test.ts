import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays, basketTotal, contentChanged, deadlineFor, isDistrict, isoWeekday, londonTime, menuReadiness, minimumShortfall,
  mondayOf, readinessChecklist, rotationWeek, weekdaysFrom, windowsOverlap, type BasketDay,
} from './logic.ts'
import type { DishRole, OlDayDish, OlDayMeal } from './types.ts'

const ok = { recipe_ok: true, ingredients_ok: true, allergens_ok: true, portion_ok: true, veg_recipe_ok: true, veg_ingredients_ok: true, veg_preparation_ok: true, approved_by: 'a', approved_at: 'now' }
const meal = (over: Partial<OlDayMeal> = {}): OlDayMeal => ({ id: 'm', template_id: 't', meal_type: 'chicken', main_dish_name: 'Main A', description: null, portion_amount: 150, portion_unit: 'g', recipe: 'r', ingredients: 'i', allergens: [], price_pence: null, is_offered: true, costing_recipe_id: null, ...ok, ...over })
const dish = (role: DishRole, over: Partial<OlDayDish> = {}): OlDayDish => ({ id: role, template_id: 't', role, name: `Dish ${role}`, menu_item_id: null, portion_amount: 100, portion_unit: 'g', recipe: 'r', ingredients: 'i', allergens: [], costing_recipe_id: null, ...ok, ...over })
const fourDishes = () => (['rice', 'vegetable_1', 'vegetable_2', 'dessert'] as DishRole[]).map((r) => dish(r))

test('dates: weekdays and Mondays', () => {
  assert.equal(isoWeekday('2026-12-07'), 1)
  assert.equal(isoWeekday('2026-12-13'), 7)
  assert.equal(mondayOf('2026-12-10'), '2026-12-07')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.deepEqual(weekdaysFrom('2026-12-11', 4), ['2026-12-11', '2026-12-14', '2026-12-15'])
})

test('rotation week matches the design worked example (start Mon 4 Jan 2027)', () => {
  const s = '2027-01-04'
  assert.equal(rotationWeek('2027-01-04', s), 1)
  assert.equal(rotationWeek('2027-01-13', s), 2)
  assert.equal(rotationWeek('2027-01-29', s), 4)
  assert.equal(rotationWeek('2027-02-01', s), 1)
  assert.equal(rotationWeek('2027-03-30', s), 1)
  assert.equal(rotationWeek('2027-01-03', s), null)
  assert.equal(rotationWeek('2027-01-04', null), null)
})

test('deadline: previous weekday 17:00 Glasgow time, Monday uses Friday, GMT and BST', () => {
  assert.equal(deadlineFor('2026-12-08', '17:00:00').toISOString(), '2026-12-07T17:00:00.000Z')       // GMT
  assert.equal(deadlineFor('2026-12-07', '17:00:00').toISOString(), '2026-12-04T17:00:00.000Z')       // Monday -> Friday
  assert.equal(deadlineFor('2027-06-15', '17:00').toISOString(), '2027-06-14T16:00:00.000Z')          // BST = UTC+1
  assert.equal(londonTime('2027-03-29', '17:00').toISOString(), '2027-03-29T16:00:00.000Z')           // day after clocks go forward
  assert.equal(londonTime('2026-10-26', '17:00').toISOString(), '2026-10-26T17:00:00.000Z')           // day after clocks go back
  assert.equal(deadlineFor('2026-12-08', '17:00', '2026-12-07T12:00:00Z').toISOString(), '2026-12-07T12:00:00.000Z')
})

test('publishing readiness mirrors ol_menu_ready', () => {
  assert.equal(menuReadiness([], fourDishes()), 'No meal type is offered.')
  assert.equal(menuReadiness([meal()], fourDishes().slice(0, 3)), 'Rice, two vegetables and dessert are all needed.')
  assert.match(menuReadiness([meal({ portion_ok: false })], fourDishes()) ?? '', /Main A is not fully approved/)
  assert.match(menuReadiness([meal({ portion_amount: null })], fourDishes()) ?? '', /not fully approved/)
  assert.match(menuReadiness([meal()], [...fourDishes().slice(0, 3), dish('dessert', { allergens_ok: false })]) ?? '', /Dish dessert is not fully approved/)
  assert.equal(menuReadiness([meal()], fourDishes()), null)
  assert.match(menuReadiness([meal({ meal_type: 'vegetarian', veg_preparation_ok: false })], fourDishes()) ?? '', /three vegetarian checks/)
  assert.match(menuReadiness([meal({ meal_type: 'vegetarian' })], [...fourDishes().slice(1), dish('rice', { veg_ingredients_ok: false })]) ?? '', /three vegetarian checks/)
  assert.equal(menuReadiness([meal({ meal_type: 'vegetarian', is_offered: false, veg_recipe_ok: false }), meal()], fourDishes()), null)
  const list = readinessChecklist([meal({ recipe_ok: false })], fourDishes())
  assert.equal(list.filter((i) => !i.done).length, 1)
})

test('sign-off resets only when content changes', () => {
  assert.equal(contentChanged({ recipe: 'a', price_pence: 1 }, { recipe: 'a', price_pence: 2 }), false)
  assert.equal(contentChanged({ recipe: 'a' }, { recipe: 'b' }), true)
  assert.equal(contentChanged({ allergens: ['egg'] }, { allergens: ['egg', 'milk'] }), true)
})

test('basket: delivery minimum per day, never added across days', () => {
  const day = (d: string, q: number): BasketDay => ({ date: d, meals: [{ meal_type: 'chicken', quantity: q, unit_price_pence: 949, names: [] }] })
  const zone = { minimum_type: 'meals' as const, minimum_amount: 3 }
  assert.equal(minimumShortfall(zone, day('2026-12-08', 3)), null)
  assert.equal(minimumShortfall(zone, day('2026-12-09', 2)), 'at least 3 meals for delivery')
  assert.equal(minimumShortfall({ minimum_type: 'value', minimum_amount: 2000 }, day('2026-12-08', 2)), 'at least £20.00 of food for delivery')
  assert.equal(minimumShortfall(null, day('2026-12-08', 1)), null)
  assert.equal(basketTotal([day('a', 2), day('b', 3), day('c', 0)], 300), 2 * 949 + 300 + 3 * 949 + 300)
})

test('validators: postcode districts and window overlap', () => {
  assert.ok(isDistrict('G2')); assert.ok(isDistrict(' g61 ')); assert.ok(isDistrict('EH1')); assert.ok(!isDistrict('G2 4AB')); assert.ok(!isDistrict('2G'))
  const w = (s: string, e: string, d = [1, 2, 3, 4, 5]) => ({ start_time: s, end_time: e, weekdays: d })
  assert.ok(windowsOverlap(w('11:30', '12:30'), w('12:00', '13:00')))
  assert.ok(!windowsOverlap(w('11:30', '12:00'), w('12:00', '12:30')))
  assert.ok(!windowsOverlap(w('11:30', '12:30', [1]), w('11:30', '12:30', [2])))
})
