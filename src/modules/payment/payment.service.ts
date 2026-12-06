import { paymentsCollection } from "./payment.model.ts"

const loadAllPayments = async() =>{
    const cursor = paymentsCollection.find();
    const result = await cursor.toArray();
    return result;
}

export default {
    loadAllPayments
}