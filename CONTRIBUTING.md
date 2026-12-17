## How to Contribute

We love contributions! If you have ideas, bug fixes or new features to add, follow the steps below to contribute to GrabEverything:

1.  **Fork the repository:**
    Click the "Fork" button in the top-right corner of the GrabEverything GitHub page to create a copy of the project in your account.

2.  **Clone the forked repository:**
    Clone your fork to your local machine:
    ```bash
    git clone https://github.com/noejunior299/grab-everything.git
    ```

3.  **Create a new branch:**
    Create a new branch for your changes, following the naming convention:
    *   `feature/feature-name`: For new features.
    *   `fix/bug-name`: For bug fixes.
    *   `docs/documentation-update`: For documentation updates.
    *   `refactor/refactor-name`: For code refactors.
    ```bash
    git checkout -b your-branch-name
    ```

4.  **Make your changes:**
    Implement your changes, add new features or fix bugs. Make sure to follow the existing code conventions.

5.  **Test your changes:**
    Before submitting, test your changes to make sure everything works as expected and that you did not introduce new problems. Run the e2e suite with `xvfb-run -a npm test` (or `npm test` if you have a display).

6.  **Commit your changes:**
    Commit with a clear, concise message describing what was done.
    ```bash
    git add .
    git commit -m "feat: Add new feature X" # or "fix: Fix bug Y"
    ```

7.  **Push your changes to GitHub:**
    Push your branch to your forked repository:
    ```bash
    git push origin your-branch-name
    ```

8.  **Open a Pull Request (PR):**
    Go to your forked repository page on GitHub. You will see a "Compare & pull request" button. Click it, fill in the PR details (describe your changes, why they are needed, etc.) and submit. Our team will review your changes and, if approved, they will be merged into the main project.
