import { physicsData } from './physics.js';
// Import or define other subject data here

export const SYLLABUS = {
  JEE: {
    "Physics": physicsData,
    "Physical Chemistry": [ /* ... */ ],
    "Inorganic Chemistry": [ /* ... */ ],
    "Organic Chemistry": [ /* ... */ ],
    "Mathematics": [ /* ... */ ]
  },
  NEET: {
    "Physics": physicsData, // or neetPhysicsData
    "Physical Chemistry": [ /* ... */ ],
    "Inorganic Chemistry": [ /* ... */ ],
    "Organic Chemistry": [ /* ... */ ],
    "Biology": [
      {
        name: "Diversity in Living World",
        subtopics: ["What is Living?", "Biological Classification", "Plant Kingdom", "Animal Kingdom"]
      },
      // ... Add Biology chapters here
    ]
  }
};
