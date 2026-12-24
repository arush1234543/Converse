import express from "express";
import * as controller from "../controllers/message.controller.js";
import { protect } from "../middlewares/auth.middleware.js";

const router = express.Router();
router.use(protect);

router.get("/search", controller.search);
router.get("/:id/file", controller.file);
router.patch("/:id", controller.edit);
router.delete("/:id", controller.remove);
router.post("/:id/reactions", controller.react);

export default router;
