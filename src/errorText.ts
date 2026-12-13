const known: Record<string, string> = {
  "Сервер не ответил.": "error.network",
  "Ошибка запроса": "error.request",
  "Код не найден": "club.referMiss",
  "Нельзя указать свой код": "club.referSelf",
  "Код уже привязан": "club.referDone",
};

export function errorText(message: string, t: (key: string) => string) {
  const key = known[message];
  return key ? t(key) : message;
}
