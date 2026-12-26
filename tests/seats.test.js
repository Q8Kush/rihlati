'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const seats = require('../src/seats');

// قاعدة بيانات وهمية: تذاكر الرحلة فقط
const fakeDb = (rows) => ({ prepare: () => ({ all: () => rows }) });
const trip = { id: 1, seat_count: 9 }; // صفين 2+2 + صف أخير 5
const occ = (id, seat, gender, order, phone) => ({ id, seat_no: seat, gender, order_id: order, contact_phone: phone });

test('ترتيب المقاعد والجيران: الممر بيفصل، والصف الأخير متصل', () => {
  const nb = seats.neighbors(9);
  assert.deepEqual(nb.get(1), [2]);
  assert.deepEqual(nb.get(2), [1]); // الممر بين 2 و3
  assert.deepEqual(nb.get(3), [4]);
  assert.deepEqual(nb.get(7), [6, 8]); // الصف الأخير 5 مقاعد
});

test('راجل جنب سيدة من حجز تاني: مرفوض، وفي مقاعد بعيدة', () => {
  const d = fakeDb([occ(10, 1, 'f', 100, '0911')]);
  assert.throws(() => seats.checkLadyRule(d, trip, [{ seat: 2, gender: 'm' }], { contactPhone: '0922' }), (e) => e.code === 'lady_seat');
  // راكب ما حدد الجنس = نفس الحكم
  assert.throws(() => seats.checkLadyRule(d, trip, [{ seat: 2, gender: '' }], { contactPhone: '0922' }), (e) => e.code === 'lady_seat');
  // سيدة جنب سيدة: مسموح
  seats.checkLadyRule(d, trip, [{ seat: 2, gender: 'f' }], { contactPhone: '0922' });
  // مقعد بعيد: مسموح
  seats.checkLadyRule(d, trip, [{ seat: 3, gender: 'm' }], { contactPhone: '0922' });
});

test('العائلة: نفس الحجز أو نفس رقم الحاجز مسموح', () => {
  const d = fakeDb([occ(10, 1, 'f', 100, '0911')]);
  seats.checkLadyRule(d, trip, [{ seat: 2, gender: 'm' }], { contactPhone: '0911' });
  seats.checkLadyRule(d, trip, [{ seat: 2, gender: 'm' }], { orderId: 100, contactPhone: '0999' });
});

test('المقاعد التانية خلصت: الراجل يقدر يقعد جنب سيدة', () => {
  // كل المقاعد محجوزة ما عدا 2 (جنب سيدة) و9 (جنب سيدة في المقعد 8)
  const rows = [occ(1, 1, 'f', 1, 'a'), occ(3, 3, 'm', 3, 'c'), occ(4, 4, 'm', 4, 'd'), occ(5, 5, 'm', 5, 'e'),
    occ(6, 6, 'm', 6, 'f'), occ(7, 7, 'm', 7, 'g'), occ(8, 8, 'f', 8, 'h')];
  seats.checkLadyRule(fakeDb(rows), trip, [{ seat: 2, gender: 'm' }], { contactPhone: 'z' });
});

test('تغيير المقعد: التذكرة نفسها ما بتتعد في مكانها القديم', () => {
  // سيدة في 2 بتبدل لمقعد 4، وراجل غريب في 1: مقعد 2 القديم ما يحسب سيدة جنب الراجل
  const d = fakeDb([occ(10, 2, 'f', 100, '0911'), occ(11, 1, 'm', 101, '0922')]);
  seats.checkLadyRule(d, trip, [{ seat: 4, gender: 'f' }], { orderId: 100, contactPhone: '0911', ignoreTicketIds: [10] });
  // راجل بيبدل من 5 لمقعد 3 جنب سيدة غريبة في 4: مرفوض
  const d2 = fakeDb([occ(20, 4, 'f', 200, '0933'), occ(21, 5, 'm', 201, '0944')]);
  assert.throws(() => seats.checkLadyRule(d2, trip, [{ seat: 3, gender: 'm' }], { orderId: 201, contactPhone: '0944', ignoreTicketIds: [21] }), (e) => e.code === 'lady_seat');
});
