import { MongoClient } from 'mongodb';
import 'dotenv/config'


const client = new MongoClient(`mongodb://${process.env.DB_USER}:${process.env.DB_PASS}@ac-xxfkydq-shard-00-00.clj6bhi.mongodb.net:27017,ac-xxfkydq-shard-00-01.clj6bhi.mongodb.net:27017,ac-xxfkydq-shard-00-02.clj6bhi.mongodb.net:27017/?ssl=true&replicaSet=atlas-52hk5c-shard-0&authSource=admin`);


export async function connectToMongoDB() {
    try {
        await client.connect();
        console.log("You successfully connected to MongoDB!");
        return client;
    } catch (err) {
        console.dir(err);
    }
}

export const db = client.db("HaatNexus");