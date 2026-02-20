function createAuthController({
  password,
  createSession,
  getValidSession,
  clearSession,
  sessionCookie,
  sessionTtlMs
}) {
  function requireAuth(req, res, next) {
    if (!getValidSession(req)) {
      return res.status(401).json({ error: "Unauthorized." });
    }
    return next();
  }

  function login(req, res) {
    const provided =
      typeof req.body?.password === "string" ? req.body.password : "";
    if (provided !== password) {
      return res.status(401).json({ error: "Invalid password." });
    }

    const { token, expiresAt } = createSession();
    res.cookie(sessionCookie, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: sessionTtlMs
    });
    return res.json({ ok: true, expiresAt });
  }

  function logout(req, res) {
    const token = req.cookies[sessionCookie];
    if (token) {
      clearSession(token);
    }
    res.clearCookie(sessionCookie);
    return res.json({ ok: true });
  }

  function session(req, res) {
    const current = getValidSession(req);
    return res.json({ authenticated: Boolean(current) });
  }

  return {
    requireAuth,
    login,
    logout,
    session
  };
}

module.exports = {
  createAuthController
};
