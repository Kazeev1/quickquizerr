import { useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import type { Test } from '../types';
import { authUrl, currentPath } from '../lib/returnTo';
import { useAuth } from '../contexts/AuthContext';

/**
 * Returns a handler that adds a test to the user's favorites or removes it.
 * `onChange` is called right away with the new state (optimistic) and again with
 * the old state if the request fails. Guests are sent to the login page.
 */
export function useFavoriteToggle(onChange: (testId: number, isFavorite: boolean) => void) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const pending = useRef(new Set<number>());

  return useCallback(
    async (test: Test) => {
      if (!user) {
        navigate(authUrl(currentPath()));
        return;
      }
      if (pending.current.has(test.id)) return;
      pending.current.add(test.id);
      const next = !test.is_favorite;
      onChange(test.id, next);
      try {
        if (next) await api.post(`/tests/${test.id}/favorite`);
        else await api.delete(`/tests/${test.id}/favorite`);
      } catch {
        onChange(test.id, !next);
      } finally {
        pending.current.delete(test.id);
      }
    },
    [user, navigate, onChange],
  );
}
