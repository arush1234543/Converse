import express from "express";
import * as controller from "../controllers/notification.controller.js";
import { protect } from "../middlewares/auth.middleware.js";

const router = express.Router();
router.use(protect);

router.get("/", controller.list);
router.post("/read-all", controller.readAll);
router.patch("/:id/read", controller.read);
router.delete("/:id", controller.remove);

export default router;
