export default function ProjectsLoading() {
  return (
    <main className="cd-project-main" aria-busy="true">
      <h1>Projects</h1>
      <p role="status">Loading projects...</p>
      <div className="cd-project-skeleton" aria-hidden="true" />
      <div className="cd-project-skeleton" aria-hidden="true" />
    </main>
  );
}
