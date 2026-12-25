import { monthKeyFromDate } from '../domain/calculations';
import { isValidIsoDate } from '../domain/paymentValidation';

const months = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const genitive = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const weekdays = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

export function monthTitle(month: string) {
  const [y, m] = month.split('-');
  return `${months[Number(m) - 1]} ${y}`;
}

export function dayTitle(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return `${d} ${genitive[m - 1]}, ${weekdays[day]}`;
}

export function moveMonth(month: string, offset: number) {
  const [y, m] = month.split('-').map(Number);
  return monthKeyFromDate(new Date(y, m - 1 + offset, 1));
}

export function formatDate(date: string) {
  return date.split('-').reverse().join('.');
}

export function parseDate(input: string) {
  const date = input.trim().replace(/^(\d{2})\.?(\d{2})\.?(\d{4})$/, '$3-$2-$1');
  return isValidIsoDate(date) ? date : null;
}

export function count(value: number) {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}

export function shifts(value: number) {
  const unit = value % 10;
  const teens = value % 100 >= 11 && value % 100 <= 14;
  const noun = !Number.isInteger(value) ? 'смены' : teens ? 'смен' :
    unit === 1 ? 'смена' : unit >= 2 && unit <= 4 ? 'смены' : 'смен';
  return `${count(value)} ${noun}`;
}
