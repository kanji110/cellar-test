const express = require("express");

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function registerApiRoutes(app, { authController, itemsController }) {
  const router = express.Router();

  router.post("/login", asyncRoute(authController.login));
  router.post("/logout", asyncRoute(authController.logout));
  router.get("/session", asyncRoute(authController.session));

  router.get(
    "/items",
    authController.requireAuth,
    asyncRoute(itemsController.listItems),
  );
  router.post(
    "/items",
    authController.requireAuth,
    asyncRoute(itemsController.addItem),
  );
  router.post(
    "/items/:id/adjust",
    authController.requireAuth,
    asyncRoute(itemsController.adjustItem),
  );
  router.delete(
    "/items",
    authController.requireAuth,
    asyncRoute(itemsController.clearItems),
  );
  router.delete(
    "/items/:id",
    authController.requireAuth,
    asyncRoute(itemsController.removeItem),
  );
  app.use("/api", router);
}

module.exports = {
  registerApiRoutes,
};
