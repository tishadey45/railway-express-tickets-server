import { Router } from "express";
import userController from "./user.controller.ts";

export const userRouter = Router();

userRouter.post("/register", userController.register);
userRouter.post("/login", userController.login);
