function createItemsController({ store }) {
  async function listItems(req, res) {
    const items = await store.listItems();
    return res.json({ items });
  }

  async function addItem(req, res) {
    const name = typeof req.body?.name === "string" ? req.body.name : "";
    if (name.trim().length < 1 || name.trim().length > 120) {
      return res
        .status(400)
        .json({ error: "Item name must be 1-120 characters." });
    }
    try {
      const item = await store.addItem(name);
      return res.status(201).json({ item });
    } catch (err) {
      if (err.code === "DUPLICATE_ITEM") {
        return res.status(409).json({ error: err.message });
      }
      if (err.code === "INVALID_NAME") {
        return res.status(400).json({ error: err.message });
      }
      throw err;
    }
  }

  async function adjustItem(req, res) {
    const id = Number(req.params.id);
    const delta = Number(req.body?.delta);
    if (
      !Number.isInteger(id) ||
      !Number.isInteger(delta) ||
      ![-1, 1].includes(delta)
    ) {
      return res.status(400).json({ error: "delta must be 1 or -1." });
    }

    try {
      const item = await store.adjustCount(id, delta);
      return res.json({ item });
    } catch (err) {
      if (err.code === "ITEM_NOT_FOUND") {
        return res.status(404).json({ error: err.message });
      }
      throw err;
    }
  }
  async function removeItem(req, res) {
    const id = Number(req.params.id);

    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: "Invalid item id." });
    }

    try {
      await store.removeItem(id);
      return res.json({ ok: true });
    } catch (err) {
      if (err.code === "ITEM_NOT_FOUND") {
        return res.status(404).json({ error: err.message });
      }
      throw err;
    }
  }
  async function clearItems(req, res) {
    const { removed } = await store.clearAllItems();
    return res.json({ ok: true, removed });
  }

  return {
    listItems,
    addItem,
    adjustItem,
    removeItem,
    clearItems,
  };
}

module.exports = {
  createItemsController,
};
