import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
} from 'react';
import {
  supabase,
  isSupabaseConfigured,
  validateSupabaseConfig,
} from '../lib/supabase.js';

export const AuthContext = createContext(null);

const recoveryCallbackAtStartup = (() => {
  if (typeof window === 'undefined') return null;

  const url = new window.URL(window.location.href);
  const hashParams = new window.URLSearchParams(url.hash.slice(1));
  const queryType = url.searchParams.get('type');
  const hashType = hashParams.get('type');
  const hasRecoveryTokens =
    (url.searchParams.get('access_token') && url.searchParams.get('refresh_token')) ||
    (hashParams.get('access_token') && hashParams.get('refresh_token'));

  if (url.pathname.endsWith('/reset-password') && url.searchParams.has('code')) {
    return 'pkce';
  }
  if ((queryType === 'recovery' || hashType === 'recovery') && hasRecoveryTokens) {
    return 'implicit';
  }
  return null;
})();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [initializationError, setInitializationError] = useState(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, currentSession) => {
      if (!isMounted) return;

      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED' ||
        event === 'PASSWORD_RECOVERY'
      ) {
        setSession(currentSession ?? null);
        setUser(currentSession?.user ?? null);
        if (event === 'PASSWORD_RECOVERY') {
          setIsPasswordRecovery(true);
        } else if (event === 'SIGNED_IN') {
          setIsPasswordRecovery(false);
        }
      } else if (event === 'SIGNED_OUT') {
        setSession(null);
        setUser(null);
        setIsPasswordRecovery(false);
      } else if (event === 'INITIAL_SESSION') {
        if (currentSession) {
          setSession(currentSession);
          setUser(currentSession.user ?? null);
        }
      }
    });

    const initializeAuth = async () => {
      try {
        const { error: callbackError } = await supabase.auth.initialize();
        if (isMounted && callbackError) {
          setInitializationError(callbackError.message);
        } else if (isMounted && recoveryCallbackAtStartup) {
          const currentUrl = new window.URL(window.location.href);
          const currentHash = new window.URLSearchParams(currentUrl.hash.slice(1));
          const callbackWasConsumed =
            recoveryCallbackAtStartup === 'pkce'
              ? !currentUrl.searchParams.has('code')
              : !(
                  currentUrl.searchParams.has('access_token') ||
                  currentUrl.searchParams.has('refresh_token') ||
                  currentHash.has('access_token') ||
                  currentHash.has('refresh_token')
                );
          if (callbackWasConsumed) {
            setIsPasswordRecovery(true);
          }
        }
      } catch (err) {
        if (isMounted) {
          setInitializationError(err?.message || 'Failed to initialize authentication');
        }
      }

      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (!isMounted) return;
        if (sessionError) {
          setError(sessionError.message);
        } else if (data?.session) {
          setSession(data.session);
          setUser(data.session.user ?? null);
        } else {
          setSession(null);
          setUser(null);
        }
      } catch (err) {
        if (isMounted) {
          setError(err?.message || 'Failed to restore session');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    initializeAuth();

    return () => {
      isMounted = false;
      subscription?.unsubscribe?.();
    };
  }, []);

  const signUp = useCallback(async (arg1, arg2, arg3) => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    let email;
    let password;
    let options = {};

    if (typeof arg1 === 'string') {
      email = arg1;
      password = arg2;
      options = arg3 || {};
    } else if (arg1 && typeof arg1 === 'object') {
      email = arg1.email;
      password = arg1.password;
      options = arg1.options || {};
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options,
    });

    if (signUpError) {
      throw signUpError;
    }

    return data;
  }, []);

  const signIn = useCallback(async (arg1, arg2) => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    let email;
    let password;

    if (typeof arg1 === 'string') {
      email = arg1;
      password = arg2;
    } else if (arg1 && typeof arg1 === 'object') {
      email = arg1.email;
      password = arg1.password;
    }

    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      throw signInError;
    }

    return data;
  }, []);

  const signOut = useCallback(async () => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      throw signOutError;
    }

    setSession(null);
    setUser(null);
    setIsPasswordRecovery(false);
  }, []);

  const updatePassword = useCallback(async (newPassword) => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    const { data, error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      throw updateError;
    }

    if (data?.user) {
      setUser(data.user);
    }
    setIsPasswordRecovery(false);

    return data;
  }, []);

  const exchangeCodeForSession = useCallback(async (code) => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      throw exchangeError;
    }

    if (data?.session) {
      setSession(data.session);
      setUser(data.session.user ?? null);
    }

    return data;
  }, []);

  const resetPasswordForEmail = useCallback(async (email, options = {}) => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    const { data, error: resetError } = await supabase.auth.resetPasswordForEmail(email, options);
    if (resetError) {
      throw resetError;
    }

    return data;
  }, []);

  const setSessionDirect = useCallback(async ({ access_token, refresh_token }) => {
    if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
      validateSupabaseConfig();
    }
    setError(null);

    const { data, error: setSessionError } = await supabase.auth.setSession({
      access_token,
      refresh_token,
    });

    if (setSessionError) {
      throw setSessionError;
    }

    if (data?.session) {
      setSession(data.session);
      setUser(data.session.user ?? null);
    }

    return data;
  }, []);

  const value = useMemo(
    () => ({
      user,
      session,
      loading,
      error,
      initializationError,
      isPasswordRecovery,
      signUp,
      signIn,
      signOut,
      updatePassword,
      exchangeCodeForSession,
      resetPasswordForEmail,
      setSessionDirect,
      isConfigured: isSupabaseConfigured,
    }),
    [
      user,
      session,
      loading,
      error,
      initializationError,
      isPasswordRecovery,
      signUp,
      signIn,
      signOut,
      updatePassword,
      exchangeCodeForSession,
      resetPasswordForEmail,
      setSessionDirect,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
