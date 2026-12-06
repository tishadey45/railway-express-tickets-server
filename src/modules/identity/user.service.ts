import { ObjectId } from "mongodb";
import { compare, hash } from "bcryptjs";

import { usersCollection, type User, type UserRole } from "./user.model.ts";

const PASSWORD_HASH_ROUNDS = 10;

const findByEmail = async (email: string): Promise<User | null> => {
  return usersCollection.findOne({ email });
};

const createUser = async (input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}): Promise<User> => {
  const now = new Date().toISOString();
  const passwordHash = await hash(input.password, PASSWORD_HASH_ROUNDS);

  const user: User = {
    _id: new ObjectId().toHexString(),
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
    createdAt: now,
    updatedAt: now,
  };

  await usersCollection.insertOne(user);
  return user;
};

const verifyPassword = async (
  password: string,
  passwordHash: string,
): Promise<boolean> => {
  return compare(password, passwordHash);
};

export default {
  findByEmail,
  createUser,
  verifyPassword,
};
