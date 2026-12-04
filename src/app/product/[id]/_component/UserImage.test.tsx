import { render, screen } from '@testing-library/react';
import UserImage from './UserImage';

test('shows an available email below the author name', () => {
  render(
    <UserImage user={{ name: '작품 작성자' }} email="author@example.test" />
  );
  expect(screen.getByText('작품 작성자').nextElementSibling).toBe(
    screen.getByText('author@example.test')
  );
});

test('omits the email row when no email is available', () => {
  render(<UserImage user={{ name: '작품 작성자' }} />);
  expect(screen.getByText('작품 작성자').nextElementSibling).toBeNull();
});
