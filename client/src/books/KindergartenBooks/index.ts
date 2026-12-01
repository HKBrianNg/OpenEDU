// client/src/books/KindergartenBooks/index.ts

import BookManager from '../../utils/BookManager';
import type { BookEntry } from '../../utils/BookManager';
import KindergartenBooks from './KindergartenBooks';

const kindergartenBooksEntry: BookEntry = {
  id: 'KindergartenBooks',
  title: (t: (key: string) => string) => t('books.menu.kindergarten.title'),
  description: (t: (key: string) => string) => t('books.menu.kindergarten.desc'),
  icon: '📖',
  // 桌面「书籍」就是国际幼稚园课程，Web 的 /books 里放第一张卡
  order: 0,
  component: KindergartenBooks,
};

BookManager.register(kindergartenBooksEntry);

export default KindergartenBooks;
