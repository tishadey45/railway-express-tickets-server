import { Router } from "express";


import { requireRole } from "../../middleware/require-role.ts";
import trainController from "./train.controller.ts";

export const trainRouter = Router();

// Create a new all train
trainRouter.get("/", trainController.getAllTrains);

// Create a new train
trainRouter.post(
  "/",
  requireRole("OPERATOR", "ADMIN"),
  trainController.createTrain,
);

// Get a single train (public).
trainRouter.get("/:id", trainController.getTrainById);


