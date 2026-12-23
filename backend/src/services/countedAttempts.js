// «Работа над ошибками» — повторение, а не попытка: она не входит ни в какую статистику
// (прогресс, админка, лента). На подбор вопросов быстрого теста она влияет через question_stats.

/** SQL-условие для test_results и test_progress; alias — псевдоним таблицы в запросе. */
const countedAttempt = (alias) => `COALESCE(${alias ? `${alias}.` : ''}mode, 'normal') != 'mistakes'`;

/** То же для событий user_logs, где режим лежит в details. */
const countedEvent = (alias) => {
  const details = `${alias ? `${alias}.` : ''}details`;
  return `COALESCE(CASE WHEN json_valid(${details}) THEN json_extract(${details}, '$.mode') END, 'normal') != 'mistakes'`;
};

module.exports = { countedAttempt, countedEvent };
