import express from "express";
import * as userController from "../controllers/user.controller.js";
import * as authController from "../controllers/auth.controller.js";
import { protect } from "../middlewares/auth.middleware.js";

const router = express.Router();
router.use(protect)

router.route("/me").get(authController.getMe).post(authController.getMe);
router.post("/logout-all", authController.logoutAll);

router.get("/search", userController.searchUsers);
router.patch("/change-username", userController.changeUsername);
router.patch("/profile", userController.updateProfile);

export default router;
