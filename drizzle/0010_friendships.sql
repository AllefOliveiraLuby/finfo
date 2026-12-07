CREATE TABLE `friendships` (
  `requester_id` text NOT NULL,
  `addressee_id` text NOT NULL,
  `status` text NOT NULL DEFAULT 'pending',
  `created_at` integer NOT NULL,
  PRIMARY KEY (`requester_id`, `addressee_id`)
);
