# Notification service tests

Run the commands from `Notification_service`.

| Command | Coverage |
| --- | --- |
| `npm test` | Event validation, recipient roles, consumer acknowledgement and error handling |
| `npm run test:integration` | HTTP authentication, MongoDB persistence, pagination, unread counts and read actions |
| `npm run test:rabbitmq` | Real RabbitMQ delivery, duplicate and malformed events |
| `npm run test:producers` | Real ride publishing and booking lifecycle producers through RabbitMQ and MongoDB |

Integration tests use `TEST_MONGO_URI` (default `mongodb://127.0.0.1:27017`) and `TEST_RABBITMQ_URL` (defaults to the configured RabbitMQ URL). The producer test also accepts `TEST_DATABASE_URL` and otherwise reads the local booking service database configuration. Each suite uses uniquely named test databases and broker resources which it removes after execution.
