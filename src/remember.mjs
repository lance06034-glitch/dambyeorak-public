import { useEffect, useState } from 'react';

// 이 PC에만 기억하는 화면 상태 (구역 크기, 쓰다 만 글)
export function useRemembered(key, initial, isValid) {
  const [value, setValue] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      return isValid(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 저장 공간이 없어도 화면은 계속 쓸 수 있다.
    }
  }, [key, value]);
  return [value, setValue];
}
