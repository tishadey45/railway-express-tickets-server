import { ObjectId, type Filter } from "mongodb";

import { trainCollection, type NewTrain, type Train } from "./train.model.ts";

export type TrainFilter = {
  origin?: string;
  destination?: string;
};

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const loadTrains = async (filter?: TrainFilter): Promise<Train[]> => {
  const query: Filter<Train> = {};

  // Basic route search: case-insensitive partial station names. Dated-service
  // matching stays deferred under DAMB-001.
  if (filter?.origin) {
    query.origin = {
      $regex: escapeRegex(filter.origin),
      $options: "i",
    };
  }
  if (filter?.destination) {
    query.destination = {
      $regex: escapeRegex(filter.destination),
      $options: "i",
    };
  }

  // `createdBy` is internal ownership metadata and is not part of the public
  // train search response.
  return trainCollection
    .find(query, { projection: { createdBy: 0 } })
    .toArray();
};

const findTrainById = async (id: string): Promise<Train | null> => {
  // `createdBy` is hidden from the public single-train response too.
  return trainCollection.findOne(
    { _id: id },
    { projection: { createdBy: 0 } },
  );
};

const createTrain = async (
  input: NewTrain,
  createdBy: string,
): Promise<Train> => {
  const now = new Date().toISOString();
  const train: Train = {
    _id: new ObjectId().toHexString(),
    ...input,
    timezone: "Asia/Dhaka",
    capacity: 100,
    confirmedCount: 0,
    createdBy,
    createdAt: now,
    updatedAt: now,
  };

  await trainCollection.insertOne(train);
  return train;
};

const updateTrain = async (
  id: string,
  changes: Partial<NewTrain>,
): Promise<Train | null> => {
  // `updatedAt` is always server-managed, so it is applied here (never trusted
  // from the request body).
  return trainCollection.findOneAndUpdate(
    { _id: id },
    { $set: { ...changes, updatedAt: new Date().toISOString() } },
    { returnDocument: "after", projection: { createdBy: 0 } },
  );
};

const deleteTrain = async (id: string): Promise<boolean> => {
  const result = await trainCollection.deleteOne({ _id: id });
  return result.deletedCount === 1;
};

export default {
  loadTrains,
  findTrainById,
  createTrain,
  updateTrain,
  deleteTrain,
};
